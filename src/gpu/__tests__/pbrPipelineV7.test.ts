import { describe, expect, it } from 'vitest';
import { migrateDocumentState } from '../../engine/document/persistence';
import { createDefaultDocument } from '../../engine/document/schema';
import { computeTargetRasterSize, type MasterRasterizer } from '../masterRasterizer';
import { PBRPipeline } from '../pbrPipeline';
import alphaDilateFrag from '../shaders/alphaDilate.frag?raw';
import channelBlitFrag from '../shaders/channelBlit.frag?raw';
import heightSynthesizeFrag from '../shaders/heightSynthesize.frag?raw';
import jfaStepFrag from '../shaders/jfaStep.frag?raw';
import normalAoFrag from '../shaders/normalAo.frag?raw';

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

function createUniformSpyWebGL2() {
  let nextId = 1;
  let getUniformLocationCalls = 0;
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
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,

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
    getUniformLocation: (_prog: unknown, name: string) => {
      getUniformLocationCalls += 1;
      return name;
    },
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
    deleteTexture: () => {},
    activeTexture: () => {},
    bindTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    pixelStorei: (pname: number, param: unknown) => {
      if (pname === 0x9241) {
        uniformValues.UNPACK_PREMULTIPLY_ALPHA_WEBGL = param;
      }
    },
    createFramebuffer: () => ({ id: nextId++ }),
    deleteFramebuffer: () => {},
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    checkFramebufferStatus: () => 0x8cd5,
    drawBuffers: () => {},
    viewport: () => {},
    drawArrays: () => {},
  } as unknown as WebGL2RenderingContext;

  return {
    gl,
    uniformValues,
    getUniformLocationCalls: () => getUniformLocationCalls,
  };
}

describe('SPEC V7 Phase 2: PBR Shader Hardening & Brocade Migration', () => {
  it('caches all WebGLUniformLocations at init and performs zero lookups during runLive', () => {
    const spy = createUniformSpyWebGL2();
    const colorCanvas = createMockCanvasPair().canvas;
    const maskCanvas = createMockCanvasPair().canvas;
    const mockRasterizer = {
      rasterize: (doc: ReturnType<typeof createDefaultDocument>, maxDim: number) => {
        const size = computeTargetRasterSize(doc.tileWidth, doc.tileHeight, maxDim);
        return { width: size.width, height: size.height, colorCanvas, maskCanvas };
      },
    } as unknown as MasterRasterizer;

    const pipeline = new PBRPipeline({
      gl: spy.gl,
      glCanvas: createMockCanvasPair().canvas,
      rasterizer: mockRasterizer,
      createTransferCanvas: createMockCanvasPair,
    });

    const afterInitCalls = spy.getUniformLocationCalls();
    expect(afterInitCalls).toBeGreaterThan(20);

    const doc = createDefaultDocument('Uniform Cache Test');
    doc.symmetry.mode = 'frieze-p1m1';
    doc.pbr.materialMode = 'sheer-lace';
    pipeline.runLive(doc);
    expect(spy.uniformValues.UNPACK_PREMULTIPLY_ALPHA_WEBGL).toBe(false);
    expect(spy.uniformValues.uHalfDrop).toBe(0);
    expect(spy.uniformValues.uMaterialMode).toBe(0);

    // Second run with half-drop + opaque-brocade
    doc.symmetry.mode = 'wall-halfdrop';
    doc.pbr.materialMode = 'opaque-brocade';
    pipeline.runLive(doc);
    expect(spy.uniformValues.uHalfDrop).toBe(1);
    expect(spy.uniformValues.uMaterialMode).toBe(1);

    // Zero additional getUniformLocation calls after constructor
    expect(spy.getUniformLocationCalls()).toBe(afterInitCalls);

    pipeline.dispose();
  });

  it('enforces straight-alpha, parabolic profile, tangent micro-twist, half-drop, and brocade roughness in GLSL', () => {
    // Fix B-10: no erroneous / alpha division
    expect(alphaDilateFrag).not.toContain('/ max(col.a');
    expect(alphaDilateFrag).not.toContain('/ max(seedCol.a');
    expect(heightSynthesizeFrag).not.toContain('1.0 / max(alpha');
    expect(heightSynthesizeFrag).not.toContain('mask.g * invA');

    // Parabolic cross-section + tangent gradient + max() blending
    expect(heightSynthesizeFrag).toContain('sqrt(max(0.0, 1.0 - (1.0 - d) * (1.0 - d)))');
    expect(heightSynthesizeFrag).toContain('vec2 t = vec2(-g.y, g.x);');
    expect(heightSynthesizeFrag).toContain('max(hProfile, hFlatBase)');

    // Half-drop wrapping in JFA & Normal/AO
    expect(jfaStepFrag).toContain('uHalfDrop');
    expect(normalAoFrag).toContain('uHalfDrop');

    // Roughness modulation for opaque-brocade (0.78 matte vs 0.32 satin)
    expect(channelBlitFrag).toContain('uMaterialMode');
    expect(channelBlitFrag).toContain('0.78');
    expect(channelBlitFrag).toContain('0.32');
  });

  it('migrates legacy and opaque-brocade PBRConfig safely in migrateDocumentState', () => {
    const doc = createDefaultDocument('Brocade Migration');

    // Legacy doc missing materialMode & brocadeBaseColor
    const legacyRaw = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    const legacyPbr = legacyRaw.pbr as Record<string, unknown>;
    delete legacyPbr.materialMode;
    delete legacyPbr.brocadeBaseColor;
    const migratedLegacy = migrateDocumentState(legacyRaw);
    expect(migratedLegacy).not.toBeNull();
    expect(migratedLegacy!.pbr.materialMode).toBe('sheer-lace');
    expect(migratedLegacy!.pbr.brocadeBaseColor).toBe('#23202A');

    // Valid opaque-brocade round-trips intact
    doc.pbr.materialMode = 'opaque-brocade';
    doc.pbr.brocadeBaseColor = '#1B2A3A';
    const migratedBrocade = migrateDocumentState(doc);
    expect(migratedBrocade!.pbr.materialMode).toBe('opaque-brocade');
    expect(migratedBrocade!.pbr.brocadeBaseColor).toBe('#1B2A3A');

    // Invalid materialMode coerces safely to sheer-lace
    const badRaw = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    (badRaw.pbr as Record<string, unknown>).materialMode = 'invalid-mode';
    (badRaw.pbr as Record<string, unknown>).brocadeBaseColor = '';
    const migratedBad = migrateDocumentState(badRaw);
    expect(migratedBad!.pbr.materialMode).toBe('sheer-lace');
    expect(migratedBad!.pbr.brocadeBaseColor).toBe('#23202A');
  });
});
