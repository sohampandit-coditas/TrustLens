/** The few WebGL helpers that the light and the conversation's ball share. */
export class Program {
  private readonly program: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    [vertex, fragment]: readonly [string, string],
  ) {
    this.program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error('The light cannot be drawn here.');
    }
  }

  use(): this {
    this.gl.useProgram(this.program);
    return this;
  }

  /** Sets numbers by name: one to four of them for a float or a vector. */
  set(values: Record<string, number | readonly number[]>): this {
    const { gl } = this;
    for (const [name, value] of Object.entries(values)) {
      const at = this.at(name);
      if (typeof value === 'number') {
        gl.uniform1f(at, value);
      } else if (value.length === 2) {
        gl.uniform2fv(at, value);
      } else if (value.length === 3) {
        gl.uniform3fv(at, value);
      } else {
        gl.uniform4fv(at, value);
      }
    }
    return this;
  }

  setInt(name: string, value: number): this {
    this.gl.uniform1i(this.at(name), value);
    return this;
  }

  private at(name: string): WebGLUniformLocation | null {
    if (!this.places.has(name)) {
      this.places.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.places.get(name)!;
  }
}

/** True without a usable graphics card, as on many remote desktops. Drawing is then slow. */
export function drawnByProcessor(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

export interface Target {
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
  width: number;
  height: number;
}

export function target(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  format: number,
  smooth: boolean,
  levels = 1,
): Target {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, levels, format, width, height);
  const near = smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : near,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return { texture, frame, width, height };
}
