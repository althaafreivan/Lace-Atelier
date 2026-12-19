import type { DocumentStore } from '../engine/document/documentStore';
import type { DocumentState } from '../engine/document/schema';
import { getWrapAxes } from '../engine/geometry/symmetry';
import { computeTargetRasterSize, MasterRasterizer } from './masterRasterizer';
import { computeJfaSteps } from './pbrMath';
import alphaDilateFrag from './shaders/alphaDilate.frag?raw';
import channelBlitFrag from './shaders/channelBlit.frag?raw';
import fullscreenQuadVert from './shaders/fullscreenQuad.vert?raw';
import heightSynthesizeFrag from './shaders/heightSynthesize.frag?raw';
import jfaSeedFrag from './shaders/jfaSeed.frag?raw';
import jfaStepFrag from './shaders/jfaStep.frag?raw';
import normalAoFrag from './shaders/normalAo.frag?raw';

export interface PBRTransferCanvases {
  albedo: HTMLCanvasElement;
  alpha: HTMLCanvasElement;
  height: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  ao: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
}

export interface PBRRenderPayload {
  width: number;
  height: number;
  jfaSteps: number;
  textureVersion: number;
  dimensionsChanged: boolean;
  canvases: PBRTransferCanvases;
}

export type PBRUpdatedListener = (payload: PBRRenderPayload) => void;

export interface PBRPipelineDeps {
  gl?: WebGL2RenderingContext;
  glCanvas?: HTMLCanvasElement;
  rasterizer?: MasterRasterizer;
  createTransferCanvas?: () => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
}

export interface ExportPixelBuffers {
  width: number;
  height: number;
  albedo: Uint8Array;
  alpha: Uint8Array;
  heightFloat: Float32Array;
  normal: Uint8Array;
  ao: Uint8Array;
  roughness: Uint8Array;
}

interface RenderTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [
      Number.isFinite(r) ? r : 1,
      Number.isFinite(g) ? g : 1,
      Number.isFinite(b) ? b : 1,
    ];
  }
  return [1, 1, 1];
}

function flipRowsUint8(src: Uint8Array, width: number, height: number, channels = 4): Uint8Array {
  const out = new Uint8Array(src.length);
  const rowBytes = width * channels;
  for (let y = 0; y < height; y++) {
    const srcOffset = (height - 1 - y) * rowBytes;
    const dstOffset = y * rowBytes;
    out.set(src.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
  }
  return out;
}

function createTransferCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D transfer canvas context');
  return { canvas, ctx };
}

export class PBRPipeline {
  private readonly glCanvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly rasterizer: MasterRasterizer;
  private readonly supportsFloatFbo: boolean;
  private readonly quadVao: WebGLVertexArrayObject;

  private readonly progJfaSeed: WebGLProgram;
  private readonly progJfaStep: WebGLProgram;
  private readonly progHeight: WebGLProgram;
  private readonly progNormalAo: WebGLProgram;
  private readonly progAlphaDilate: WebGLProgram;
  private readonly progBlit: WebGLProgram;
  private readonly uniformCache = new Map<
    WebGLProgram,
    Record<string, WebGLUniformLocation | null>
  >();

  private colorTex: WebGLTexture | null = null;
  private maskTex: WebGLTexture | null = null;

  private allocatedWidth = 0;
  private allocatedHeight = 0;
  private textureVersion = 0;
  private lastPayload: PBRRenderPayload | null = null;
  private readonly listeners = new Set<PBRUpdatedListener>();
  private jfaPing: RenderTarget | null = null;
  private jfaPong: RenderTarget | null = null;
  private heightRt: RenderTarget | null = null;
  private normalTex: WebGLTexture | null = null;
  private aoTex: WebGLTexture | null = null;
  private normalAoFbo: WebGLFramebuffer | null = null;
  private albedoRt: RenderTarget | null = null;
  private roughnessRt: RenderTarget | null = null;

  private readonly transfers: {
    albedo: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
    alpha: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
    height: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
    normal: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
    ao: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
    roughness: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
  };

  private throttleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRunAt = 0;
  private disposed = false;

  constructor(deps?: PBRPipelineDeps) {
    this.rasterizer = deps?.rasterizer ?? new MasterRasterizer();
    this.glCanvas = deps?.glCanvas ?? document.createElement('canvas');
    this.glCanvas.width = 512;
    this.glCanvas.height = 512;

    const gl =
      deps?.gl ??
      this.glCanvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
      });
    if (!gl) {
      throw new Error('WebGL2 is required for Lace Atelier PBR Pipeline');
    }
    this.gl = gl;

    const floatExt = gl.getExtension('EXT_color_buffer_float');
    this.supportsFloatFbo = Boolean(floatExt) && this.testFloatFboCompleteness();

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Failed to create WebGL2 VAO');
    this.quadVao = vao;

    this.progJfaSeed = this.linkProgram(fullscreenQuadVert, jfaSeedFrag);
    this.cacheUniforms(this.progJfaSeed, ['uMaskTex', 'uMode', 'uUsePacked8']);

    this.progJfaStep = this.linkProgram(fullscreenQuadVert, jfaStepFrag);
    this.cacheUniforms(this.progJfaStep, [
      'uPrevJfa',
      'uTexelSize',
      'uStepPx',
      'uAspectX',
      'uAspectY',
      'uWrapX',
      'uWrapY',
      'uHalfDrop',
      'uUsePacked8',
    ]);

    this.progHeight = this.linkProgram(fullscreenQuadVert, heightSynthesizeFrag);
    this.cacheUniforms(this.progHeight, [
      'uMaskTex',
      'uInteriorJfa',
      'uBevelRadiusPx',
      'uWeaveScale',
      'uWeaveIntensity',
      'uTexelSize',
      'uAspectX',
      'uAspectY',
      'uWrapX',
      'uWrapY',
      'uHalfDrop',
      'uUsePacked8',
    ]);

    this.progNormalAo = this.linkProgram(fullscreenQuadVert, normalAoFrag);
    this.cacheUniforms(this.progNormalAo, [
      'uHeightTex',
      'uMaskTex',
      'uTexelSize',
      'uNormalStrength',
      'uDirectX',
      'uAoStrength',
      'uAoRadiusPx',
      'uWrapX',
      'uWrapY',
      'uHalfDrop',
    ]);

    this.progAlphaDilate = this.linkProgram(fullscreenQuadVert, alphaDilateFrag);
    this.cacheUniforms(this.progAlphaDilate, [
      'uColorTex',
      'uExteriorJfa',
      'uDilationPx',
      'uBaseColorTint',
      'uAspectX',
      'uAspectY',
      'uWrapX',
      'uWrapY',
      'uHalfDrop',
      'uMaterialMode',
      'uBrocadeBaseColor',
      'uUsePacked8',
    ]);

    this.progBlit = this.linkProgram(fullscreenQuadVert, channelBlitFrag);
    this.cacheUniforms(this.progBlit, [
      'uTex',
      'uHeightTex',
      'uChannelMode',
      'uMaterialMode',
      'uRoughnessBase',
    ]);

    this.colorTex = this.createTexture2D(2, 2, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.maskTex = this.createTexture2D(2, 2, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);

    const makeTransfer = deps?.createTransferCanvas ?? createTransferCanvas;
    this.transfers = {
      albedo: makeTransfer(),
      alpha: makeTransfer(),
      height: makeTransfer(),
      normal: makeTransfer(),
      ao: makeTransfer(),
      roughness: makeTransfer(),
    };
  }

  public getCanvases(): PBRTransferCanvases {
    return {
      albedo: this.transfers.albedo.canvas,
      alpha: this.transfers.alpha.canvas,
      height: this.transfers.height.canvas,
      normal: this.transfers.normal.canvas,
      ao: this.transfers.ao.canvas,
      roughness: this.transfers.roughness.canvas,
    };
  }

  public isFloatFboActive(): boolean {
    return this.supportsFloatFbo;
  }

  public getAllocatedSize(): { width: number; height: number } {
    return { width: this.allocatedWidth, height: this.allocatedHeight };
  }

  public getTextureVersion(): number {
    return this.textureVersion;
  }

  public getLastPayload(): PBRRenderPayload | null {
    return this.lastPayload;
  }

  public subscribe(listener: PBRUpdatedListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public scheduleLiveUpdate(
    store: DocumentStore,
    onComplete?: () => void,
    throttleMs = 32,
  ): void {
    if (this.disposed) return;
    const isDragging = store.getHistoryManager().isTransactionActive();
    const now = performance.now();

    if (!isDragging) {
      if (this.throttleTimer !== null) {
        clearTimeout(this.throttleTimer);
        this.throttleTimer = null;
      }
      this.runLive(store.getDocument());
      this.lastRunAt = now;
      onComplete?.();
      return;
    }

    const elapsed = now - this.lastRunAt;
    if (elapsed >= throttleMs) {
      if (this.throttleTimer !== null) {
        clearTimeout(this.throttleTimer);
        this.throttleTimer = null;
      }
      this.runLive(store.getDocument());
      this.lastRunAt = now;
      onComplete?.();
      return;
    }

    if (this.throttleTimer === null) {
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        if (this.disposed) return;
        this.runLive(store.getDocument());
        this.lastRunAt = performance.now();
        onComplete?.();
      }, throttleMs - elapsed);
    }
  }

  public runLive(doc: DocumentState): PBRRenderPayload {
    if (this.disposed) {
      return (
        this.lastPayload ?? {
          width: Math.max(1, this.allocatedWidth),
          height: Math.max(1, this.allocatedHeight),
          jfaSteps: 1,
          textureVersion: this.textureVersion,
          dimensionsChanged: false,
          canvases: this.getCanvases(),
        }
      );
    }
    const gl = this.gl;
    const maxDim = doc.pbr.previewResolution;
    const { width, height } = computeTargetRasterSize(doc.tileWidth, doc.tileHeight, maxDim);

    const dimensionsChanged = this.ensureLiveTargets(width, height);
    const raster = this.rasterizer.rasterize(doc, maxDim);

    this.uploadCanvasTexture(this.colorTex!, raster.colorCanvas);
    this.uploadCanvasTexture(this.maskTex!, raster.maskCanvas);

    const { wrapX, wrapY } = getWrapAxes(doc.symmetry.mode);
    const halfDrop = doc.symmetry.mode === 'wall-halfdrop' ? 1 : 0;
    const materialMode = doc.pbr.materialMode === 'opaque-brocade' ? 1 : 0;
    const usePacked8 = this.supportsFloatFbo ? 0 : 1;
    const aspectScale = width / Math.max(1, doc.tileWidth);

    // Run Interior JFA -> Height -> Normal/AO
    const interiorTarget = this.runJfa(
      width,
      height,
      0,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      this.jfaPing!,
      this.jfaPong!,
    );

    this.runHeightPass(
      doc,
      width,
      height,
      interiorTarget.tex,
      this.heightRt!.fbo,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      aspectScale,
    );

    this.runNormalAoPass(
      doc,
      width,
      height,
      this.heightRt!.tex,
      this.normalAoFbo!,
      wrapX,
      wrapY,
      halfDrop,
      aspectScale,
    );

    // Run Exterior JFA -> Albedo Edge Dilation
    const exteriorTarget = this.runJfa(
      width,
      height,
      1,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      this.jfaPing!,
      this.jfaPong!,
    );

    this.runAlphaDilatePass(
      doc,
      width,
      height,
      exteriorTarget.tex,
      this.albedoRt!.fbo,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      materialMode,
      aspectScale,
    );

    // Blit all 6 channels to 2D transfer canvases without gl.readPixels
    this.blitToTransfer(width, height, this.albedoRt!.tex, 0, materialMode, doc.pbr.roughnessBase, this.heightRt!.tex, this.transfers.albedo);
    this.blitToTransfer(width, height, this.maskTex!, 1, materialMode, doc.pbr.roughnessBase, this.heightRt!.tex, this.transfers.alpha);
    this.blitToTransfer(width, height, this.heightRt!.tex, 0, materialMode, doc.pbr.roughnessBase, this.heightRt!.tex, this.transfers.height);
    this.blitToTransfer(width, height, this.normalTex!, 0, materialMode, doc.pbr.roughnessBase, this.heightRt!.tex, this.transfers.normal);
    this.blitToTransfer(width, height, this.aoTex!, 0, materialMode, doc.pbr.roughnessBase, this.heightRt!.tex, this.transfers.ao);
    this.blitToTransfer(width, height, this.maskTex!, 2, materialMode, doc.pbr.roughnessBase, this.heightRt!.tex, this.transfers.roughness);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.textureVersion += 1;
    const jfaSteps = Math.ceil(Math.log2(Math.max(2, Math.max(width, height))));
    const payload: PBRRenderPayload = {
      width,
      height,
      jfaSteps,
      textureVersion: this.textureVersion,
      dimensionsChanged,
      canvases: this.getCanvases(),
    };
    this.lastPayload = payload;
    for (const listener of this.listeners) {
      listener(payload);
    }
    return payload;
  }

  /**
   * Dedicated temporary offscreen high-resolution render for 4K export.
   * Does not resize live preview FBOs and immediately disposes temporary GPU resources.
   */
  public renderToPixels(doc: DocumentState, maxDim: number): ExportPixelBuffers {
    const gl = this.gl;
    const { width, height } = computeTargetRasterSize(doc.tileWidth, doc.tileHeight, maxDim);
    const raster = this.rasterizer.rasterize(doc, maxDim);

    const tempColorTex = this.createTexture2D(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const tempMaskTex = this.createTexture2D(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);

    if (typeof gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL === 'number') {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, tempColorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, raster.colorCanvas);
    gl.bindTexture(gl.TEXTURE_2D, tempMaskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, raster.maskCanvas);

    const useFloat = this.supportsFloatFbo;
    const usePacked8 = useFloat ? 0 : 1;
    const jfaInternal = useFloat ? gl.RGBA16F : gl.RGBA8;
    const jfaType = useFloat ? gl.FLOAT : gl.UNSIGNED_BYTE;
    const jfaA = this.createRenderTarget(width, height, jfaInternal, gl.RGBA, jfaType, gl.NEAREST);
    const jfaB = this.createRenderTarget(width, height, jfaInternal, gl.RGBA, jfaType, gl.NEAREST);
    const heightRt = this.createRenderTarget(width, height, jfaInternal, gl.RGBA, jfaType, gl.LINEAR);
    const normalRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const aoRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const albedoRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const roughRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const alphaRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);

    const mrtFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, mrtFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, normalRt.tex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, aoRt.tex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    try {
      const { wrapX, wrapY } = getWrapAxes(doc.symmetry.mode);
      const halfDrop = doc.symmetry.mode === 'wall-halfdrop' ? 1 : 0;
      const materialMode = doc.pbr.materialMode === 'opaque-brocade' ? 1 : 0;
      const aspectScale = width / Math.max(1, doc.tileWidth);

      const interior = this.runJfaWithMask(
        width,
        height,
        0,
        usePacked8,
        wrapX,
        wrapY,
        halfDrop,
        tempMaskTex,
        jfaA,
        jfaB,
      );
      this.runHeightPassWithMask(
        doc,
        width,
        height,
        tempMaskTex,
        interior.tex,
        heightRt.fbo,
        usePacked8,
        wrapX,
        wrapY,
        halfDrop,
        aspectScale,
      );
      this.runNormalAoPassWithMask(
        doc,
        width,
        height,
        tempMaskTex,
        heightRt.tex,
        mrtFbo,
        wrapX,
        wrapY,
        halfDrop,
        aspectScale,
      );

      const exterior = this.runJfaWithMask(
        width,
        height,
        1,
        usePacked8,
        wrapX,
        wrapY,
        halfDrop,
        tempMaskTex,
        jfaA,
        jfaB,
      );
      this.runAlphaDilatePassWithTextures(
        doc,
        width,
        height,
        tempColorTex,
        exterior.tex,
        albedoRt.fbo,
        usePacked8,
        wrapX,
        wrapY,
        halfDrop,
        materialMode,
        aspectScale,
      );

      // Render alpha & roughness into 8-bit FBOs
      this.drawBlitToFbo(width, height, tempMaskTex, 1, materialMode, doc.pbr.roughnessBase, heightRt.tex, alphaRt.fbo);
      this.drawBlitToFbo(width, height, tempMaskTex, 2, materialMode, doc.pbr.roughnessBase, heightRt.tex, roughRt.fbo);

      const readRgba8 = (fbo: WebGLFramebuffer): Uint8Array => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        const raw = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        return flipRowsUint8(raw, width, height, 4);
      };

      const albedo = readRgba8(albedoRt.fbo);
      const alpha = readRgba8(alphaRt.fbo);
      const normal = readRgba8(normalRt.fbo);
      const ao = readRgba8(aoRt.fbo);
      const roughness = readRgba8(roughRt.fbo);

      const heightFloat = new Float32Array(width * height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, heightRt.fbo);
      if (useFloat) {
        const rawFloat = new Float32Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, rawFloat);
        for (let y = 0; y < height; y++) {
          const srcRow = height - 1 - y;
          for (let x = 0; x < width; x++) {
            heightFloat[y * width + x] = Math.max(
              0,
              Math.min(1, rawFloat[(srcRow * width + x) * 4]),
            );
          }
        }
      } else {
        const rawByte = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rawByte);
        for (let y = 0; y < height; y++) {
          const srcRow = height - 1 - y;
          for (let x = 0; x < width; x++) {
            heightFloat[y * width + x] = rawByte[(srcRow * width + x) * 4] / 255;
          }
        }
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { width, height, albedo, alpha, heightFloat, normal, ao, roughness };
    } finally {
      gl.deleteFramebuffer(mrtFbo);
      this.deleteRenderTarget(jfaA);
      this.deleteRenderTarget(jfaB);
      this.deleteRenderTarget(heightRt);
      this.deleteRenderTarget(normalRt);
      this.deleteRenderTarget(aoRt);
      this.deleteRenderTarget(albedoRt);
      this.deleteRenderTarget(roughRt);
      this.deleteRenderTarget(alphaRt);
      gl.deleteTexture(tempColorTex);
      gl.deleteTexture(tempMaskTex);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.throttleTimer !== null) {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
    }

    const gl = this.gl;
    this.disposeLiveTargets();
    if (this.colorTex) {
      gl.deleteTexture(this.colorTex);
      this.colorTex = null;
    }
    if (this.maskTex) {
      gl.deleteTexture(this.maskTex);
      this.maskTex = null;
    }
    gl.deleteVertexArray(this.quadVao);
    gl.deleteProgram(this.progJfaSeed);
    gl.deleteProgram(this.progJfaStep);
    gl.deleteProgram(this.progHeight);
    gl.deleteProgram(this.progNormalAo);
    gl.deleteProgram(this.progAlphaDilate);
    gl.deleteProgram(this.progBlit);
    this.uniformCache.clear();
  }

  private cacheUniforms(prog: WebGLProgram, names: readonly string[]): void {
    const map: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) {
      map[name] = this.gl.getUniformLocation(prog, name);
    }
    this.uniformCache.set(prog, map);
  }

  private getUniform(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let map = this.uniformCache.get(prog);
    if (!map) {
      map = {};
      this.uniformCache.set(prog, map);
    }
    if (!(name in map)) {
      map[name] = this.gl.getUniformLocation(prog, name);
    }
    return map[name];
  }

  private testFloatFboCompleteness(): boolean {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) return false;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return status === gl.FRAMEBUFFER_COMPLETE;
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create WebGL2 shader');
    gl.shaderSource(shader, source.trimStart());
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader error';
      gl.deleteShader(shader);
      throw new Error(`Shader compilation failed: ${log}`);
    }
    return shader;
  }

  private linkProgram(vertSrc: string, fragSrc: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vertSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fragSrc);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create WebGL2 program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) ?? 'Unknown link error';
      gl.deleteProgram(prog);
      throw new Error(`Program link failed: ${log}`);
    }
    return prog;
  }

  private createTexture2D(
    width: number,
    height: number,
    internalFormat: number,
    format: number,
    type: number,
    filter: number,
  ): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create WebGL2 texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null);
    return tex;
  }

  private createRenderTarget(
    width: number,
    height: number,
    internalFormat: number,
    format: number,
    type: number,
    filter: number,
  ): RenderTarget {
    const gl = this.gl;
    const tex = this.createTexture2D(width, height, internalFormat, format, type, filter);
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error('Failed to create WebGL2 framebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  private deleteRenderTarget(rt: RenderTarget | null): void {
    if (!rt) return;
    this.gl.deleteFramebuffer(rt.fbo);
    this.gl.deleteTexture(rt.tex);
  }

  private disposeLiveTargets(): void {
    const gl = this.gl;
    this.deleteRenderTarget(this.jfaPing);
    this.deleteRenderTarget(this.jfaPong);
    this.deleteRenderTarget(this.heightRt);
    this.deleteRenderTarget(this.albedoRt);
    this.deleteRenderTarget(this.roughnessRt);
    if (this.normalAoFbo) gl.deleteFramebuffer(this.normalAoFbo);
    if (this.normalTex) gl.deleteTexture(this.normalTex);
    if (this.aoTex) gl.deleteTexture(this.aoTex);
    this.jfaPing = null;
    this.jfaPong = null;
    this.heightRt = null;
    this.albedoRt = null;
    this.roughnessRt = null;
    this.normalAoFbo = null;
    this.normalTex = null;
    this.aoTex = null;
  }

  private ensureLiveTargets(width: number, height: number): boolean {
    if (this.allocatedWidth === width && this.allocatedHeight === height && this.jfaPing) {
      return false;
    }
    const gl = this.gl;
    this.disposeLiveTargets();
    if (this.colorTex) gl.deleteTexture(this.colorTex);
    if (this.maskTex) gl.deleteTexture(this.maskTex);

    this.colorTex = this.createTexture2D(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.maskTex = this.createTexture2D(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);

    this.allocatedWidth = width;
    this.allocatedHeight = height;

    const jfaInternal = this.supportsFloatFbo ? gl.RGBA16F : gl.RGBA8;
    const jfaType = this.supportsFloatFbo ? gl.FLOAT : gl.UNSIGNED_BYTE;

    this.jfaPing = this.createRenderTarget(width, height, jfaInternal, gl.RGBA, jfaType, gl.NEAREST);
    this.jfaPong = this.createRenderTarget(width, height, jfaInternal, gl.RGBA, jfaType, gl.NEAREST);
    this.heightRt = this.createRenderTarget(width, height, jfaInternal, gl.RGBA, jfaType, gl.LINEAR);
    this.albedoRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.roughnessRt = this.createRenderTarget(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);

    this.normalTex = this.createTexture2D(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.aoTex = this.createTexture2D(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const mrtFbo = gl.createFramebuffer();
    if (!mrtFbo) throw new Error('Failed to create MRT framebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, mrtFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.normalTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.aoTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.normalAoFbo = mrtFbo;

    if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
      this.glCanvas.width = width;
      this.glCanvas.height = height;
    }
    for (const entry of Object.values(this.transfers)) {
      if (entry.canvas.width !== width || entry.canvas.height !== height) {
        entry.canvas.width = width;
        entry.canvas.height = height;
        entry.ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
    }
    return true;
  }

  private uploadCanvasTexture(tex: WebGLTexture, source: HTMLCanvasElement): void {
    const gl = this.gl;
    if (typeof gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL === 'number') {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  private drawFullscreen(fbo: WebGLFramebuffer | null, width: number, height: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private runJfa(
    width: number,
    height: number,
    mode: 0 | 1,
    usePacked8: number,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    ping: RenderTarget,
    pong: RenderTarget,
  ): RenderTarget {
    return this.runJfaWithMask(
      width,
      height,
      mode,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      this.maskTex!,
      ping,
      pong,
    );
  }

  private runJfaWithMask(
    width: number,
    height: number,
    mode: 0 | 1,
    usePacked8: number,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    maskTex: WebGLTexture,
    ping: RenderTarget,
    pong: RenderTarget,
  ): RenderTarget {
    const gl = this.gl;
    gl.useProgram(this.progJfaSeed);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.uniform1i(this.getUniform(this.progJfaSeed, 'uMaskTex'), 0);
    gl.uniform1i(this.getUniform(this.progJfaSeed, 'uMode'), mode);
    gl.uniform1i(this.getUniform(this.progJfaSeed, 'uUsePacked8'), usePacked8);
    this.drawFullscreen(ping.fbo, width, height);

    const steps = computeJfaSteps(Math.max(width, height));
    let src = ping;
    let dst = pong;

    const maxSide = Math.max(1, width, height);
    gl.useProgram(this.progJfaStep);
    gl.uniform2f(this.getUniform(this.progJfaStep, 'uTexelSize'), 1 / width, 1 / height);
    gl.uniform1f(this.getUniform(this.progJfaStep, 'uAspectX'), width / maxSide);
    gl.uniform1f(this.getUniform(this.progJfaStep, 'uAspectY'), height / maxSide);
    gl.uniform1i(this.getUniform(this.progJfaStep, 'uWrapX'), wrapX ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progJfaStep, 'uWrapY'), wrapY ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progJfaStep, 'uHalfDrop'), halfDrop);
    gl.uniform1i(this.getUniform(this.progJfaStep, 'uUsePacked8'), usePacked8);
    const prevLoc = this.getUniform(this.progJfaStep, 'uPrevJfa');
    const stepLoc = this.getUniform(this.progJfaStep, 'uStepPx');

    for (const stepPx of steps) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(prevLoc, 0);
      gl.uniform1f(stepLoc, stepPx);
      this.drawFullscreen(dst.fbo, width, height);
      const tmp = src;
      src = dst;
      dst = tmp;
    }

    return src;
  }

  private runHeightPass(
    doc: DocumentState,
    width: number,
    height: number,
    interiorTex: WebGLTexture,
    outFbo: WebGLFramebuffer,
    usePacked8: number,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    aspectScale: number,
  ): void {
    this.runHeightPassWithMask(
      doc,
      width,
      height,
      this.maskTex!,
      interiorTex,
      outFbo,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      aspectScale,
    );
  }

  private runHeightPassWithMask(
    doc: DocumentState,
    width: number,
    height: number,
    maskTex: WebGLTexture,
    interiorTex: WebGLTexture,
    outFbo: WebGLFramebuffer,
    usePacked8: number,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    aspectScale: number,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.progHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.uniform1i(this.getUniform(this.progHeight, 'uMaskTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, interiorTex);
    gl.uniform1i(this.getUniform(this.progHeight, 'uInteriorJfa'), 1);

    gl.uniform1f(
      this.getUniform(this.progHeight, 'uBevelRadiusPx'),
      Math.max(1, doc.pbr.bevelRadiusPx * aspectScale),
    );
    gl.uniform1f(this.getUniform(this.progHeight, 'uWeaveScale'), doc.pbr.weaveScale);
    gl.uniform1f(this.getUniform(this.progHeight, 'uWeaveIntensity'), doc.pbr.weaveIntensity);
    gl.uniform2f(this.getUniform(this.progHeight, 'uTexelSize'), 1 / width, 1 / height);
    gl.uniform1f(this.getUniform(this.progHeight, 'uAspectX'), width);
    gl.uniform1f(this.getUniform(this.progHeight, 'uAspectY'), height);
    gl.uniform1i(this.getUniform(this.progHeight, 'uWrapX'), wrapX ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progHeight, 'uWrapY'), wrapY ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progHeight, 'uHalfDrop'), halfDrop);
    gl.uniform1i(this.getUniform(this.progHeight, 'uUsePacked8'), usePacked8);

    this.drawFullscreen(outFbo, width, height);
  }

  private runNormalAoPass(
    doc: DocumentState,
    width: number,
    height: number,
    heightTex: WebGLTexture,
    outMrtFbo: WebGLFramebuffer,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    aspectScale: number,
  ): void {
    this.runNormalAoPassWithMask(
      doc,
      width,
      height,
      this.maskTex!,
      heightTex,
      outMrtFbo,
      wrapX,
      wrapY,
      halfDrop,
      aspectScale,
    );
  }

  private runNormalAoPassWithMask(
    doc: DocumentState,
    width: number,
    height: number,
    maskTex: WebGLTexture,
    heightTex: WebGLTexture,
    outMrtFbo: WebGLFramebuffer,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    aspectScale: number,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.progNormalAo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, heightTex);
    gl.uniform1i(this.getUniform(this.progNormalAo, 'uHeightTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.uniform1i(this.getUniform(this.progNormalAo, 'uMaskTex'), 1);

    gl.uniform2f(this.getUniform(this.progNormalAo, 'uTexelSize'), 1 / width, 1 / height);
    gl.uniform1f(
      this.getUniform(this.progNormalAo, 'uNormalStrength'),
      doc.pbr.normalStrength,
    );
    gl.uniform1i(
      this.getUniform(this.progNormalAo, 'uDirectX'),
      doc.pbr.normalFormat === 'directx' ? 1 : 0,
    );
    gl.uniform1f(this.getUniform(this.progNormalAo, 'uAoStrength'), doc.pbr.aoStrength);
    gl.uniform1f(
      this.getUniform(this.progNormalAo, 'uAoRadiusPx'),
      Math.max(1, doc.pbr.aoRadiusPx * aspectScale),
    );
    gl.uniform1i(this.getUniform(this.progNormalAo, 'uWrapX'), wrapX ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progNormalAo, 'uWrapY'), wrapY ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progNormalAo, 'uHalfDrop'), halfDrop);

    this.drawFullscreen(outMrtFbo, width, height);
  }

  private runAlphaDilatePass(
    doc: DocumentState,
    width: number,
    height: number,
    exteriorTex: WebGLTexture,
    outFbo: WebGLFramebuffer,
    usePacked8: number,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    materialMode: number,
    aspectScale: number,
  ): void {
    this.runAlphaDilatePassWithTextures(
      doc,
      width,
      height,
      this.colorTex!,
      exteriorTex,
      outFbo,
      usePacked8,
      wrapX,
      wrapY,
      halfDrop,
      materialMode,
      aspectScale,
    );
  }

  private runAlphaDilatePassWithTextures(
    doc: DocumentState,
    width: number,
    height: number,
    colorTex: WebGLTexture,
    exteriorTex: WebGLTexture,
    outFbo: WebGLFramebuffer,
    usePacked8: number,
    wrapX: boolean,
    wrapY: boolean,
    halfDrop: number,
    materialMode: number,
    aspectScale: number,
  ): void {
    const gl = this.gl;
    const [r, g, b] = hexToRgbNorm(doc.pbr.baseColorHex);
    const [br, bg, bb] = hexToRgbNorm(doc.pbr.brocadeBaseColor ?? '#23202A');
    gl.useProgram(this.progAlphaDilate);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, colorTex);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uColorTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, exteriorTex);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uExteriorJfa'), 1);

    gl.uniform1f(
      this.getUniform(this.progAlphaDilate, 'uDilationPx'),
      Math.max(0, doc.pbr.dilationPx * aspectScale),
    );
    gl.uniform3f(this.getUniform(this.progAlphaDilate, 'uBaseColorTint'), r, g, b);
    gl.uniform1f(this.getUniform(this.progAlphaDilate, 'uAspectX'), width);
    gl.uniform1f(this.getUniform(this.progAlphaDilate, 'uAspectY'), height);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uWrapX'), wrapX ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uWrapY'), wrapY ? 1 : 0);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uHalfDrop'), halfDrop);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uMaterialMode'), materialMode);
    gl.uniform3f(this.getUniform(this.progAlphaDilate, 'uBrocadeBaseColor'), br, bg, bb);
    gl.uniform1i(this.getUniform(this.progAlphaDilate, 'uUsePacked8'), usePacked8);

    this.drawFullscreen(outFbo, width, height);
  }

  private drawBlitToFbo(
    width: number,
    height: number,
    tex: WebGLTexture,
    channelMode: number,
    materialMode: number,
    roughnessBase: number,
    heightTex: WebGLTexture,
    fbo: WebGLFramebuffer | null,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.progBlit);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.getUniform(this.progBlit, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, heightTex);
    gl.uniform1i(this.getUniform(this.progBlit, 'uHeightTex'), 1);
    gl.uniform1i(this.getUniform(this.progBlit, 'uChannelMode'), channelMode);
    gl.uniform1i(this.getUniform(this.progBlit, 'uMaterialMode'), materialMode);
    gl.uniform1f(this.getUniform(this.progBlit, 'uRoughnessBase'), roughnessBase);
    this.drawFullscreen(fbo, width, height);
  }

  private blitToTransfer(
    width: number,
    height: number,
    tex: WebGLTexture,
    channelMode: number,
    materialMode: number,
    roughnessBase: number,
    heightTex: WebGLTexture,
    target: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D },
  ): void {
    if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
      this.glCanvas.width = width;
      this.glCanvas.height = height;
    }
    if (target.canvas.width !== width || target.canvas.height !== height) {
      target.canvas.width = width;
      target.canvas.height = height;
    }
    this.drawBlitToFbo(width, height, tex, channelMode, materialMode, roughnessBase, heightTex, null);
    target.ctx.setTransform(1, 0, 0, 1, 0, 0);
    target.ctx.clearRect(0, 0, width, height);
    target.ctx.drawImage(this.glCanvas, 0, 0, width, height);
  }
}
