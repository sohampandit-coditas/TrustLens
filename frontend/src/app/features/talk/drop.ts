/** A crystal ball of liquid glass: water and light turning inside. From design/simple.html. */

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FRAGMENT = `precision highp float;uniform vec2 res;uniform float t,sp,lv,tight,heard;
float h(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}
float N(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float ribbon(vec3 q,float ph,float amp){float y=amp*sin(q.x*2.3+sp*1.3+ph)*cos(q.z*1.7-sp*.8+ph*1.7);return exp(-pow((q.y-y)*(9.-lv*3.),2.));}
void main(){vec2 p=(gl_FragCoord.xy*2.-res)/res.y*1.28;float l=length(p);vec2 u=p/max(l,1e-4);
float w=N(vec3(u*1.5,t*.55))-.5,w2=N(vec3(u*3.4+7.,t*1.3))-.5;float R=.84-tight*.10+w*(.025+lv*.09)+w2*(.003+lv*.035)+lv*.05;float d=l/R;
float px=2.56/res.y/R;float a=1.-smoothstep(1.-px*1.5,1.+px*.5,d);vec3 c=vec3(0);
float halo=exp(-max(d-1.,0.)*7.)*(1.-a)*(.10+lv*.22);
if(d<1.02){float z=sqrt(max(0.,1.-d*d));vec3 n=vec3(p/R,z);vec3 rd=refract(vec3(0,0,-1),n,.72);float len=2.*max(0.,-dot(n,rd));
vec3 A=vec3(.16,.46,1.),B=vec3(.25,.92,.86),V=vec3(.52,.40,1.);
for(int i=0;i<18;i++){float f=(float(i)+.5)/18.;vec3 q=n+rd*len*f;float r=length(q);q.xz=rot(sp*.9+r*1.6)*q.xz;q.xy=rot(sp*.45+(1.-r)*1.4)*q.xy;float e=smoothstep(1.,.62,r);float am=.34+lv*.34;
c+=(A*ribbon(q,0.,am)*1.25+B*ribbon(q.yzx,2.1,am)*.62+V*ribbon(q.zxy,4.2,am)*.55+vec3(.8,.9,1.)*exp(-r*r*(13.-lv*6.))*(.35+lv*.9))*e*(.105+lv*.05);}
c+=vec3(.05,.09,.17)*(1.-z*.55);
// Water: bright caustic threads that drift and cross, bent by the curve of the ball.
vec3 m=n*(2.6+z*.8)+rd*len*.5;m.xy+=.35*vec2(N(m*1.3+t*.35),N(m*1.3-t*.3+4.));
float c1=abs(N(m*1.7+vec3(0,t*.42,sp*.3))-.5),c2=abs(N(m*2.6-vec3(t*.33,0,sp*.2))-.5);
c+=vec3(.55,.82,1.)*(pow(1.-c1*2.,11.)+pow(1.-c2*2.,14.)*.7)*(.20+lv*.35)*(.35+.65*z);
// Shimmer: small points of light that come and go, quicker with the voice.
vec3 g=n*17.+vec3(0,-t*.5,sp*.4),cell=floor(g);float k=h(cell);
float tw=pow(.5+.5*sin(t*(2.+k*3.)+sp*2.+k*40.),6.);
c+=vec3(.9,.96,1.)*step(.9,k)*tw*smoothstep(.45,.0,length(fract(g)-.5))*(.7+lv*1.4);
float fr=pow(1.-z,2.6);c+=vec3(.66,.84,1.)*fr*(.75+.35*n.y-.25*n.x);
c+=vec3(.55,.75,1.)*exp(-pow((d-.93)*38.,2.))*(.10+.14*max(0.,-n.y+n.x));
float hi=smoothstep(.16,.0,length((n.xy-vec2(-.42,.55))*rot(.7)*vec2(1.,2.3)));c+=hi*1.15;c+=smoothstep(.055,.0,length(n.xy-vec2(-.27,.66)))*1.3;
c+=vec3(.8,.9,1.)*exp(-pow((length(n.xy)-.78)*14.,2.))*smoothstep(.2,.9,dot(u,vec2(-.55,.83)))*.45;float lo=smoothstep(.5,.0,length((n.xy-vec2(.45,-.62))*rot(.72)*vec2(.8,3.2)));c+=vec3(.5,.75,1.)*lo*.28;
float rg=fract(d*1.4+t*.9);c+=vec3(.6,.8,1.)*heard*lv*.35*exp(-pow((rg-.5)*7.,2.))*d;
c=1.-exp(-c*1.6);}
float al=a*(.86+.14*pow(1.-sqrt(max(0.,1.-d*d)),2.))+halo;gl_FragColor=vec4(c*a+vec3(.22,.5,1.)*halo,al);}`;
const NAMES = ['res', 't', 'sp', 'lv', 'tight', 'heard'] as const;

export type Mood = 'listening' | 'thinking' | 'speaking' | 'still';

export class Drop {
  private readonly gl: WebGLRenderingContext;
  private readonly uniforms: Record<string, WebGLUniformLocation | null>;
  private level = 0;
  private turn = 0;
  private tight = 0;
  private heard = 0;
  private last = 0;

  /** Throws without WebGL; the screen then shows its words alone. */
  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true });
    if (!gl) {
      throw new Error('No WebGL.');
    }
    this.gl = gl;
    const program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    this.uniforms = Object.fromEntries(
      NAMES.map((name) => [name, gl.getUniformLocation(program, name)]),
    );
  }

  /** `sound` is the real level, 0 to about 0.3, from the microphone or the reply. */
  paint(now: number, mood: Mood, sound: number, moving: boolean): void {
    const step = Math.min((now - this.last) / 1000, 0.05) || 0.016;
    this.last = now;
    const goal = mood === 'still' ? 0.02 : Math.min(0.75, 0.05 + sound * 3);
    this.level += (goal - this.level) * (1 - Math.exp(-step * 11));
    this.tight += ((mood === 'thinking' ? 1 : 0) - this.tight) * (1 - Math.exp(-step * 5));
    const hearing = mood === 'listening' && sound > 0.02 ? 1 : 0;
    this.heard += (hearing - this.heard) * (1 - Math.exp(-step * 8));
    const alive = moving && mood !== 'still';
    if (alive) {
      this.turn += step * (mood === 'thinking' ? 2.6 : 0.42 + this.level * 1.5);
    }

    const { canvas, gl } = this;
    const width = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio, 1.75));
    if (canvas.width !== width) {
      canvas.width = canvas.height = width;
    }
    gl.viewport(0, 0, width, width);
    gl.uniform2f(this.uniforms['res'], width, width);
    gl.uniform1f(this.uniforms['t'], alive ? (now / 1000) % 1000 : 0);
    gl.uniform1f(this.uniforms['sp'], this.turn);
    gl.uniform1f(this.uniforms['lv'], moving ? this.level : 0.08);
    gl.uniform1f(this.uniforms['tight'], this.tight);
    gl.uniform1f(this.uniforms['heard'], moving ? this.heard : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
