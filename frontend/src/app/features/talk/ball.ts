/**
 * The conversation: a glass ball on a polished floor, with a line of light across the screen.
 * How high the light stands follows the real sound, from the microphone or from the reply.
 */
import { Program, drawnByProcessor } from '../../scene/gl';
import { STUDIO } from '../../scene/shaders';
import { FIRST, LAST, rayColour } from '../../scene/spectrum';

const VERTEX = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 res; uniform vec3 ball; uniform float density, time, turn, level, tight, inward, awake; uniform sampler2D hues;
out vec4 o;
${STUDIO}
float h(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
mat2 turned(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
vec3 tint(float u){ return mix(texture(hues,vec2(clamp(u,.02,.98),.5)).rgb,vec3(.8,.85,1.),.10); }
void main(){
  vec2 p=vec2(gl_FragCoord.x,res.y*density-gl_FragCoord.y)/density; float floorY=ball.y+ball.z+10.; float keep=1.;
  if(p.y>floorY){ float under=p.y-floorY; p.y=floorY-under; keep=.42*exp(-under/20.)*smoothstep(44.,14.,under); }
  vec3 c=vec3(0.); float out_=abs(p.x-ball.x), up=floorY-p.y; float u=p.x/res.x;
  // The line of light. Your voice runs in to the ball; a reply runs out from it.
  float way=out_*.012+inward*time*2.4;
  float swell=.35+.65*noise(vec3(way*1.6,2.,time*.4)), fine=.45+.55*noise(vec3(p.x*.16,way*2.,5.));
  float reach=exp(-pow(out_/(res.x*.40+60.),2.)*1.6);
  float tall=3.+awake*5.*swell+level*ball.z*1.9*swell*fine*reach;
  c+=tint(u)*(exp(-up/tall)*(.55+level*.9)*(.35+.65*reach)+exp(-up*up/5.)*1.1*reach+exp(-up/(tall*3.+14.))*.10*reach);
  vec2 d=(p-ball.xy)/ball.z; float r=length(d);
  float halo=exp(-max(r-1.,0.)*7.)*(.02+level*.22); c+=mix(tint(.5+d.x*.2),vec3(.55,.62,.8),.55)*halo*step(1.,r);
  if(r<1.){ vec3 behind=c; c*=.12; vec3 n=vec3(d.x,-d.y,sqrt(1.-r*r)); vec3 ray=refract(vec3(0.,0.,-1.),n,1./1.42); float deep=-2.*dot(n,ray);
    vec3 s=vec3(0.);
    for(int i=0;i<28;i++){ float f=(float(i)+.5)/28.; vec3 q=n+ray*deep*f; float m=length(q);
      q.xz=turned(turn*.8+m*(1.5+tight*1.6))*q.xz; q.xy=turned(turn*.37+(1.-m)*1.3)*q.xy;
      float edge=smoothstep(1.,.55,m); float wave=(.24+level*.42)*sin(q.x*2.5+turn*1.2)*cos(q.z*1.9-turn*.7);
      for(int j=0;j<2;j++){ float a=float(j)*1.7; vec2 w=turned(a+.4)*q.yz; float sheet=exp(-pow((w.x-wave)*(21.-level*8.),2.));
        s+=tint(.5+.5*sin(q.x*1.7+w.y*.35+a*.12))*sheet*edge*(.24+level*.18); }
      s+=vec3(1.)*exp(-m*m*(15.-level*7.))*(.004+level*.05+tight*.02); }
    s*=.35+s*1.5; c+=s*mix(.35,1.,awake)+glassBall(n,.34)+vec3(.55,.68,.95)*pow(r,16.)*.14;
    c=mix(behind,c,smoothstep(1.,1.-2.5/(ball.z*density),r)); }
  float px=1./(ball.z*density); float lit=.5+.5*dot(d/max(r,1e-3),normalize(vec2(-.6,-.8)));
  c+=smoothstep(2.2*px,0.,abs(r-1.+px))*mix(.12,.7,lit*lit)*vec3(.85,.92,1.);
  c*=keep; float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(c,vec3(l),smoothstep(1.,6.,l)*.35);
  c=1.-exp(-c*1.35); c+=vec3(.0014,.0017,.0028);
  c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
  o=vec4(c+(h(vec3(gl_FragCoord.xy,1.))-.5)/255.,1.); }`;

export type Mood = 'listening' | 'thinking' | 'speaking' | 'still';

export class Ball {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: Program;
  private readonly density: number;
  /** Milliseconds between pictures. */
  private readonly every: number;
  private level = 0;
  private turn = 0;
  private tight = 0;
  private inward = 1;
  private awake = 1;
  private time = 0;
  private last = 0;

  /** Throws without WebGL 2; the screen then shows its words alone. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** The round button the ball is drawn on. */
    private readonly button: HTMLElement,
  ) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl) {
      throw new Error('No WebGL 2.');
    }
    this.gl = gl;
    this.program = new Program(gl, [VERTEX, FRAGMENT]);
    const slow = drawnByProcessor(gl);
    this.density = slow ? 0.4 : 1.5;
    this.every = slow ? 300 : 0;
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const colours = Array.from({ length: 128 }, (_, i) => {
      const colour = rayColour(FIRST + 15 + ((LAST - FIRST - 30) * i) / 127);
      const most = Math.max(...colour);
      return [...colour.map((value) => Math.round((255 * value) / most)), 255];
    }).flat();
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      128,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(colours),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** `sound` is the real level, 0 to about 0.3, from the microphone or the reply. */
  paint(now: number, mood: Mood, sound: number, moving: boolean): void {
    if (now - this.last < this.every) {
      return;
    }
    const step = Math.min((now - this.last) / 1000, 0.05) || 0.016;
    this.last = now;
    const near = (from: number, to: number, speed: number) =>
      from + (to - from) * (1 - Math.exp(-step * speed));
    this.level = near(this.level, mood === 'still' ? 0 : Math.min(0.8, sound * 3.2), 11);
    this.tight = near(this.tight, mood === 'thinking' ? 1 : 0, 5);
    this.inward = near(this.inward, mood === 'speaking' ? -1 : 1, 6);
    this.awake = near(this.awake, mood === 'still' ? 0 : 1, 4);
    if (moving && mood !== 'still') {
      this.time += step;
      this.turn += step * (mood === 'thinking' ? 2.4 : 0.45 + this.level * 1.5);
    }

    const { canvas, gl, button } = this;
    const density = Math.min(window.devicePixelRatio, this.density);
    const place = canvas.getBoundingClientRect();
    const round = button.getBoundingClientRect();
    const width = Math.round(place.width * density);
    const height = Math.round(place.height * density);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    this.program.use().set({
      res: [place.width, place.height],
      ball: [
        round.left - place.left + round.width / 2,
        round.top - place.top + round.height / 2,
        round.width / 2,
      ],
      density,
      time: this.time,
      turn: this.turn,
      level: moving ? this.level : this.level * 0.4,
      tight: this.tight,
      inward: this.inward,
      awake: this.awake,
      look: [0.35 * Math.sin(this.time * 0.29), 0.18 * Math.sin(this.time * 0.37)],
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
