/** The programs that draw the light. Lines of light are added up, blurred for glow, then lit. */
const HEAD = '#version 300 es\nprecision highp float;\n';

const WHOLE = `${HEAD}out vec2 uv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

/** A dark studio with a few soft lamps. The glass reflects it, and it turns slowly. */
export const STUDIO = `
uniform vec2 look;
float lamp(vec3 r, vec3 at, vec2 size){
  vec3 d=normalize(at); float f=dot(r,d); if(f<=0.) return 0.;
  vec3 u=normalize(cross(vec3(0.,1.,0.),d)), v=cross(d,u);
  vec2 e=smoothstep(size+.14, size-.10, abs(vec2(dot(r,u),dot(r,v))/f)); return e.x*e.y; }
vec3 studio(vec3 r){
  float a=look.x, b=look.y;
  r.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*r.xz; r.yz=mat2(cos(b),-sin(b),sin(b),cos(b))*r.yz;
  vec3 c=mix(vec3(.004,.005,.009),vec3(.035,.043,.065),smoothstep(-.4,1.,r.y));
  c+=lamp(r,vec3(-.60,.66,.46),vec2(.24,.38))*vec3(2.1,2.2,2.4);
  c+=lamp(r,vec3(.92,.10,.30),vec2(.06,.85))*vec3(1.1,1.2,1.4);
  c+=lamp(r,vec3(.45,.55,-.70),vec2(.34,.22))*vec3(.40,.50,.72);
  c+=lamp(r,vec3(-.70,-.35,-.60),vec2(.10,.60))*vec3(.45,.42,.75);
  c+=pow(max(dot(r,normalize(vec3(.85,-.42,.20))),0.),7.)*vec3(.42,.12,.04);
  c+=pow(max(dot(r,normalize(vec3(-.35,-.88,.20))),0.),7.)*vec3(.12,.08,.44);
  return c; }
/* A solid ball: the lamps on its near side, and the same room upside down through it. */
vec3 glassBall(vec3 n, float glass){
  vec3 v=vec3(0.,0.,-1.); float f=.045+.955*pow(1.-n.z,5.);
  vec3 inside=refract(v,n,1./1.5); vec3 far=n-2.*dot(n,inside)*inside;
  vec3 on=refract(inside,-far,1.5); if(dot(on,on)<.1) on=reflect(inside,-far);
  return studio(reflect(v,n))*f*1.5 + studio(on)*(1.-f)*glass; }`;

export const LINES = [
  `${HEAD}layout(location=0) in vec2 p; layout(location=1) in vec3 c; uniform vec2 res; out vec3 k;
void main(){ k=c; gl_Position=vec4(p.x/res.x*2.-1., 1.-p.y/res.y*2., 0., 1.); }`,
  `${HEAD}in vec3 k; out vec4 o; void main(){ o=vec4(k,1.); }`,
] as const;

/** Lets the light already drawn fade a little, so that moving light leaves no trail. */
export const FADE = [WHOLE, `${HEAD}out vec4 o; void main(){ o=vec4(0.,0.,0.,1.); }`] as const;

export const SHRINK = [
  WHOLE,
  `${HEAD}in vec2 uv; uniform sampler2D light; uniform float k; out vec4 o;
void main(){ ivec2 s=textureSize(light,0); ivec2 a=ivec2(uv*vec2(s)); vec3 c=vec3(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) c+=texelFetch(light,clamp(a+ivec2(x,y),ivec2(0),s-1),0).rgb;
  o=vec4(min(c*k/9.,vec3(24.)),1.); }`,
] as const;

export const GLOW = [
  WHOLE,
  `${HEAD}in vec2 uv; uniform sampler2D small; out vec4 o;
vec3 blur(float l){ vec2 e=exp2(l)/vec2(textureSize(small,0)); vec3 s=textureLod(small,uv,l).rgb; float w=1.;
  for(int i=0;i<16;i++){ float a=float(i)*2.39996, r=sqrt(float(i)+.7)*.6, g=exp(-r*r*.34);
    s+=textureLod(small,uv+vec2(cos(a),sin(a))*e*r,l).rgb*g; w+=g; } return s/w; }
void main(){ o=vec4(blur(.6)*.075+blur(2.)*.055+blur(3.3)*.04+blur(4.6)*.022,1.); }`,
] as const;

export const SHOW = [
  WHOLE,
  `${HEAD}in vec2 uv; out vec4 o;
uniform sampler2D light, glow; uniform float k, time, floorY, front, dim, flow, density, half_, enter;
uniform vec2 res, origin, along; uniform vec3 ball; uniform vec4 lens[4]; uniform float lit[4]; uniform int lenses;
${STUDIO}
float grain(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 p=vec2(uv.x,1.-uv.y)*res; float keep=1.;
  // Below the floor is a polished surface that shows the same scene, upside down and faint.
  if(floorY>0. && p.y>floorY){ float under=p.y-floorY; p.y=floorY-under; keep=.34*exp(-under/52.); }
  vec2 side=vec2(-along.y,along.x); vec2 s=p, d=(p-ball.xy)/max(ball.z,1.); float r=length(d);
  bool isBall=ball.z>0.;
  if(isBall && r<1.) s=ball.xy+d*ball.z*(1.-.085*sin(3.14159*r));
  vec2 at=vec2(s.x/res.x,1.-s.y/res.y);
  float x=dot(p-origin,along);
  // The glow keeps clear of the button the light leaves, and of the words it lands above.
  float soft=isBall?smoothstep(-10.,190.,x)*(floorY>0.?1.:smoothstep(0.,44.,res.y-p.y)):1.;
  vec3 c=texture(light,at).rgb*k+texture(glow,vec2(p.x/res.x,1.-p.y/res.y)).rgb*soft;
  c*=smoothstep(front+30.,front-90.,x)*smoothstep(-1.,enter,x+(isBall||enter>1.?0.:20.));
  if(isBall){ float away=r*ball.z, before=dot(p-ball.xy,along)<-.4*ball.z?1.:-1.;
    c*=1.+flow*.20*smoothstep(1.,1.5,r)*sin(away*.021+before*time*1.9); }
  else c*=1.+flow*.17*sin(x*.017-time*2.1)*sin(x*.0061-time*.9+1.);
  c*=dim;
  vec3 g=vec3(0.);
  if(isBall){ float px=1./(ball.z*density);
    if(r<1.){ vec3 n=vec3(d.x,-d.y,sqrt(1.-r*r)); g+=glassBall(n,.42); c*=1.-.35*pow(r,16.); 
      g+=vec3(.55,.68,.95)*pow(r,18.)*.16; }
    float up=.5+.5*dot(d/max(r,1e-3),normalize(vec2(-.6,-.8)));
    g+=smoothstep(2.2*px,0.,abs(r-1.+px))*mix(.10,.62,up*up)*vec3(.85,.92,1.); }
  for(int i=0;i<lenses;i++){ vec2 w=p-lens[i].xy; vec2 q=vec2(dot(w,along),dot(w,side)); float R=lens[i].z, off=lens[i].w;
    float dist=max(length(q-vec2(off,0.)),length(q+vec2(off,0.)))-R; if(dist>2.) continue;
    // A round piece of glass seen from its edge: it bulges towards the eye along its middle.
    float tx=clamp(q.x/max(sqrt(max(R*R-q.y*q.y,0.))-off,1.),-1.,1.), ty=q.y/half_;
    vec3 n=normalize(vec3(tx,ty*.8,sqrt(max(1.-tx*tx,0.))*.9+.10)); vec2 n2=along*n.x+side*n.y; n=vec3(n2.x,-n2.y,n.z);
    float in_=smoothstep(.7,-.7,dist*density); float on=mix(.45,1.,lit[i]);
    float f=.05+.95*pow(1.-n.z,4.); 
    vec3 b=studio(reflect(vec3(0.,0.,-1.),n))*f*1.5+studio(refract(vec3(0.,0.,-1.),n,.66))*.34;
    b+=vec3(.42,.52,.78)*exp(dist/7.)*.20;
    g+=b*in_*on+smoothstep(1.3,0.,abs(dist+.7))*mix(.14,.50,lit[i])*vec3(.86,.93,1.)*(q.x<0.?1.:.55); }
  c=(c+g*mix(.6,1.,dim))*keep;
  float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(c,vec3(l),smoothstep(1.,6.,l)*.35);
  c=1.-exp(-c*1.25); c+=vec3(.0014,.0017,.0028);
  c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
  o=vec4(c+(grain(gl_FragCoord.xy)-.5)/255.,1.); }`,
] as const;
