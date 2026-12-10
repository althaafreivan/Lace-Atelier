import { describe, expect, it } from 'vitest';
import { DocumentStore } from '../document/documentStore';
import { createDefaultDocument, createDefaultViewportState } from '../document/schema';
import { evaluateNumericExpression } from '../../ui/primitives/mathEval';
import { computeTargetRasterSize, type MasterRasterizer } from '../../gpu/masterRasterizer';
import { PBRPipeline } from '../../gpu/pbrPipeline';
import {
  FULL_SKIRT_NORMAL_OFFSET,
  generateProceduralSkirtGeometries,
  getDefaultSkirtDimensions,
  SKIRT_RADIAL_SEGMENTS,
} from '../../viewport3d/skirtGenerator';

function createMockCanvasPair() {
  const ctx = {
    setTransform: () => {},
    clearRect: () => {},
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 2,
    height: 2,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, ctx };
}

function createSpyWebGL2() {
  let nextId = 1;
  const deletedTextures: number[] = [];
  const deletedFramebuffers: number[] = [];
  const uniformValues: Record<string, unknown> = {};

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    FRAMEBUFFER: 0x8d40,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    COLOR_ATTACHMENT0: 0x8ce0,
    COLOR_ATTACHMENT1: 0x8ce1,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    CLAMP_TO_EDGE: 0x812f,
    NEAREST: 0x2600,
    LINEAR: 0x2601,
    RGBA8: 0x8058,
    RGBA16F: 0x881a,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    UNPACK_FLIP_Y_WEBGL: 0x9240,

    getExtension: (name: string) => (name === 'EXT_color_buffer_float' ? {} : null),
    createVertexArray: () => ({ id: nextId++ }),
    deleteVertexArray: () => {},
    bindVertexArray: () => {},
    createShader: () => ({ id: nextId++ }),
    deleteShader: () => {},
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: () => ({ id: nextId++ }),
    deleteProgram: () => {},
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram: () => {},
    getUniformLocation: (_prog: unknown, name: string) => name,
    uniform1i: (loc: string, val: number) => {
      uniformValues[loc] = val;
    },
    uniform1f: (loc: string, val: number) => {
      uniformValues[loc] = val;
    },
    uniform2f: (loc: string, x: number, y: number) => {
      uniformValues[loc] = [x, y];
    },
    uniform3f: (loc: string, x: number, y: number, z: number) => {
      uniformValues[loc] = [x, y, z];
    },
    createTexture: () => ({ id: nextId++ }),
    deleteTexture: (tex: { id: number } | null) => {
      if (tex) deletedTextures.push(tex.id);
    },
    activeTexture: () => {},
    bindTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    pixelStorei: () => {},
    createFramebuffer: () => ({ id: nextId++ }),
    deleteFramebuffer: (fb: { id: number } | null) => {
      if (fb) deletedFramebuffers.push(fb.id);
    },
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    checkFramebufferStatus: () => 0x8cd5,
    drawBuffers: () => {},
    viewport: () => {},
    drawArrays: () => {},
  } as unknown as WebGL2RenderingContext;

  return { gl, deletedTextures, deletedFramebuffers, uniformValues };
}

describe('SPEC_V3 Refactor Verifications', () => {
  it('PBRPipeline reallocates targets, updates transfer sizes & jfaSteps, and disposes cleanly on 2:1 -> 1:1 resize', () => {
    const { gl, deletedTextures, deletedFramebuffers } = createSpyWebGL2();
    const rasterPairColor = createMockCanvasPair().canvas;
    const rasterPairMask = createMockCanvasPair().canvas;
    const mockRasterizer = {
      rasterize: (doc: ReturnType<typeof createDefaultDocument>, maxDim: number) => {
        const size = computeTargetRasterSize(doc.tileWidth, doc.tileHeight, maxDim);
        return {
          width: size.width,
          height: size.height,
          colorCanvas: rasterPairColor,
          maskCanvas: rasterPairMask,
        };
      },
    } as unknown as MasterRasterizer;

    const pipeline = new PBRPipeline({
      gl,
      glCanvas: createMockCanvasPair().canvas,
      rasterizer: mockRasterizer,
      createTransferCanvas: createMockCanvasPair,
    });

    const doc = createDefaultDocument('PBR Resize Test');
    doc.pbr.previewResolution = 512;
    doc.tileWidth = 1024;
    doc.tileHeight = 512;

    // Pass 1: initial 2:1 allocation (512x256)
    const p1 = pipeline.runLive(doc);
    expect(p1.width).toBe(512);
    expect(p1.height).toBe(256);
    expect(p1.dimensionsChanged).toBe(true);
    expect(p1.jfaSteps).toBe(9);
    expect(p1.textureVersion).toBe(1);
    expect(p1.canvases.albedo.width).toBe(512);
    expect(p1.canvases.albedo.height).toBe(256);

    // Steady-state repeat: dimensionsChanged === false, zero new FBO deletions
    const fboDeletesBeforeRepeat = deletedFramebuffers.length;
    const pRepeat = pipeline.runLive(doc);
    expect(pRepeat.dimensionsChanged).toBe(false);
    expect(pRepeat.textureVersion).toBe(2);
    expect(deletedFramebuffers.length).toBe(fboDeletesBeforeRepeat);

    // Pass 2: 2:1 -> 1:1 resize (512x512) triggers full old FBO & texture disposal + reallocation
    doc.tileWidth = 1024;
    doc.tileHeight = 1024;
    const texDeletesBefore = deletedTextures.length;
    const fboDeletesBefore = deletedFramebuffers.length;

    const p2 = pipeline.runLive(doc);
    expect(p2.width).toBe(512);
    expect(p2.height).toBe(512);
    expect(p2.dimensionsChanged).toBe(true);
    expect(p2.jfaSteps).toBe(9);
    expect(p2.textureVersion).toBe(3);
    expect(p2.canvases.albedo.width).toBe(512);
    expect(p2.canvases.albedo.height).toBe(512);
    expect(p2.canvases.normal.height).toBe(512);
    // Reallocation disposes 5 renderTarget FBOs + 1 MRT FBO = 6 FBOs and all old textures
    expect(deletedFramebuffers.length - fboDeletesBefore).toBe(6);
    expect(deletedTextures.length - texDeletesBefore).toBeGreaterThanOrEqual(9);

    // Pass 3: previewResolution 512 -> 1024 in 1:1 scales cleanly to 1024x1024 & jfaSteps = 10
    doc.pbr.previewResolution = 1024;
    const p3 = pipeline.runLive(doc);
    expect(p3.width).toBe(1024);
    expect(p3.height).toBe(1024);
    expect(p3.jfaSteps).toBe(10);
    expect(p3.canvases.alpha.width).toBe(1024);
    expect(p3.canvases.alpha.height).toBe(1024);

    // Full dispose cleans up remaining FBOs & textures
    const fboBeforeDispose = deletedFramebuffers.length;
    pipeline.dispose();
    expect(deletedFramebuffers.length - fboBeforeDispose).toBe(6);
  });

  it('DocumentStore.setTileSize emits geometryDirty & tileSizeChanged immediately', () => {
    const store = new DocumentStore(createDefaultDocument('Tile Sync'));
    const events: Array<{ geometryRevision: number; geometryDirty: boolean; tileSizeChanged: boolean }> = [];
    store.onDocumentChanged((evt) => {
      events.push({
        geometryRevision: evt.geometryRevision,
        geometryDirty: evt.geometryDirty,
        tileSizeChanged: evt.tileSizeChanged,
      });
    });

    const revBefore = store.getGeometryRevision();
    store.consumeDirtyFlag('pbr'); // reset

    const committed = store.setTileSize(1024, 1024);
    expect(committed).toBe(true);
    expect(store.getGeometryRevision()).toBe(revBefore + 1);
    expect(store.isDirty('pbr')).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      geometryRevision: revBefore + 1,
      geometryDirty: true,
      tileSizeChanged: true,
    });
  });

  it('skirtGenerator supports aspect-proportional Hem Trim [0.12..0.45] and uniform Full Skirt mapping', () => {
    const vp = createDefaultViewportState();
    vp.skirtParams.displayMode = 'hem-trim';

    const hem21 = generateProceduralSkirtGeometries(vp.skirtParams, 1024, 512);
    const hem11 = generateProceduralSkirtGeometries(vp.skirtParams, 1024, 1024);

    // 1:1 hem-trim spans more vertical skirt depth than 2:1 without stretching flat
    const ySpan21 =
      hem21.laceGeometry.getAttribute('position').getY(0) -
      hem21.laceGeometry.getAttribute('position').getY(hem21.laceGeometry.getAttribute('position').count - 1);
    const ySpan11 =
      hem11.laceGeometry.getAttribute('position').getY(0) -
      hem11.laceGeometry.getAttribute('position').getY(hem11.laceGeometry.getAttribute('position').count - 1);
    expect(ySpan11).toBeGreaterThan(ySpan21);

    hem21.skirtGeometry.dispose();
    hem21.laceGeometry.dispose();
    hem11.skirtGeometry.dispose();
    hem11.laceGeometry.dispose();

    // Full-skirt covers v in [0, 1] with aspect-corrected repeatV > 1
    vp.skirtParams.displayMode = 'full-skirt';
    const full11 = generateProceduralSkirtGeometries(vp.skirtParams, 1024, 1024);
    const uvAttr = full11.laceGeometry.getAttribute('uv');
    const posAttr = full11.laceGeometry.getAttribute('position');
    const normAttr = full11.laceGeometry.getAttribute('normal');
    const dims = getDefaultSkirtDimensions(vp.skirtParams);

    // First row (v=0) offset outward from rTop by FULL_SKIRT_NORMAL_OFFSET
    const x0 = posAttr.getX(0) - normAttr.getX(0) * FULL_SKIRT_NORMAL_OFFSET;
    expect(x0).toBeCloseTo(dims.rTop, 4);
    expect(uvAttr.getX(SKIRT_RADIAL_SEGMENTS)).toBeCloseTo(dims.repeatCount, 5);
    expect(uvAttr.getY(0)).toBeGreaterThan(1);

    full11.skirtGeometry.dispose();
    full11.laceGeometry.dispose();
  });

  it('ScrubInput safe arithmetic evaluator handles expressions and falls back cleanly on invalid input', () => {
    expect(evaluateNumericExpression('1024/2', 0)).toBe(512);
    expect(evaluateNumericExpression('100+25', 0)).toBe(125);
    expect(evaluateNumericExpression('-(12 * 3) + 4', 0)).toBe(-32);
    expect(evaluateNumericExpression('256 * 1.5', 0)).toBe(384);
    expect(evaluateNumericExpression('100 / 0', 42)).toBe(42);
    expect(evaluateNumericExpression('not-math', 77)).toBe(77);
    expect(evaluateNumericExpression('', 99)).toBe(99);
  });

  it('HistoryManager coalesces an entire ScrubInput/FillSlider drag into 1 Undo step and aborts cleanly on Escape', () => {
    const store = new DocumentStore(createDefaultDocument('Scrub Coalesce'));
    const origWidth = store.getDocument().tileWidth;

    store.beginTransaction('Scrub Width', []);
    for (let step = 1; step <= 10; step++) {
      store.updateDraft((draft) => {
        draft.tileWidth = origWidth + step * 32;
      });
    }
    expect(store.commitTransaction([])).toBe(true);
    expect(store.getHistoryManager().getUndoCount()).toBe(1);
    expect(store.getDocument().tileWidth).toBe(origWidth + 320);

    // 1 Undo restores original value cleanly
    store.undo();
    expect(store.getDocument().tileWidth).toBe(origWidth);

    // Escape mid-scrub aborts without pushing to history stack
    store.beginTransaction('Abort Scrub', []);
    store.updateDraft((draft) => {
      draft.tileWidth = 1536;
    });
    expect(store.getDocument().tileWidth).toBe(1536);
    store.abortTransaction();
    expect(store.getDocument().tileWidth).toBe(origWidth);
    expect(store.getHistoryManager().getUndoCount()).toBe(0);
  });
});
