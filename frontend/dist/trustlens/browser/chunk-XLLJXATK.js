var y=Object.defineProperty,T=Object.defineProperties;var w=Object.getOwnPropertyDescriptors;var x=Object.getOwnPropertySymbols;var R=Object.prototype.hasOwnProperty,L=Object.prototype.propertyIsEnumerable;var h=(e,t,o)=>t in e?y(e,t,{enumerable:!0,configurable:!0,writable:!0,value:o}):e[t]=o,P=(e,t)=>{for(var o in t||={})R.call(t,o)&&h(e,o,t[o]);if(x)for(var o of x(t))L.call(t,o)&&h(e,o,t[o]);return e},B=(e,t)=>T(e,w(t));var b=class{constructor(t,[o,n]){this.gl=t;this.program=t.createProgram();for(let[r,i]of[[t.VERTEX_SHADER,o],[t.FRAGMENT_SHADER,n]]){let a=t.createShader(r);t.shaderSource(a,i),t.compileShader(a),t.attachShader(this.program,a)}if(t.linkProgram(this.program),!t.getProgramParameter(this.program,t.LINK_STATUS))throw new Error("The light cannot be drawn here.")}gl;program;places=new Map;use(){return this.gl.useProgram(this.program),this}set(t){let{gl:o}=this;for(let[n,r]of Object.entries(t)){let i=this.at(n);typeof r=="number"?o.uniform1f(i,r):r.length===2?o.uniform2fv(i,r):r.length===3?o.uniform3fv(i,r):o.uniform4fv(i,r)}return this}setInt(t,o){return this.gl.uniform1i(this.at(t),o),this}at(t){return this.places.has(t)||this.places.set(t,this.gl.getUniformLocation(this.program,t)),this.places.get(t)}};function U(e){let t=e.getExtension("WEBGL_debug_renderer_info"),o=t?String(e.getParameter(t.UNMASKED_RENDERER_WEBGL)):"";return/swiftshader|llvmpipe|softpipe|software|basic render/i.test(o)}function W(e,t,o,n,r,i=1){let a=e.createTexture();e.bindTexture(e.TEXTURE_2D,a),e.texStorage2D(e.TEXTURE_2D,i,n,t,o);let s=r?e.LINEAR:e.NEAREST;e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,i>1?e.LINEAR_MIPMAP_LINEAR:s),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,s),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE);let f=e.createFramebuffer();return e.bindFramebuffer(e.FRAMEBUFFER,f),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,a,0),{texture:a,frame:f,width:t,height:o}}var c=`#version 300 es
precision highp float;
`,m=`${c}out vec2 uv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`,_=`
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
  return studio(reflect(v,n))*f*1.5 + studio(on)*(1.-f)*glass; }`,I=[`${c}layout(location=0) in vec2 p; layout(location=1) in vec3 c; uniform vec2 res; out vec3 k;
void main(){ k=c; gl_Position=vec4(p.x/res.x*2.-1., 1.-p.y/res.y*2., 0., 1.); }`,`${c}in vec3 k; out vec4 o; void main(){ o=vec4(k,1.); }`],$=[m,`${c}out vec4 o; void main(){ o=vec4(0.,0.,0.,1.); }`],F=[m,`${c}in vec2 uv; uniform sampler2D light; uniform float k; out vec4 o;
void main(){ ivec2 s=textureSize(light,0); ivec2 a=ivec2(uv*vec2(s)); vec3 c=vec3(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) c+=texelFetch(light,clamp(a+ivec2(x,y),ivec2(0),s-1),0).rgb;
  o=vec4(min(c*k/9.,vec3(24.)),1.); }`],N=[m,`${c}in vec2 uv; uniform sampler2D small; out vec4 o;
vec3 blur(float l){ vec2 e=exp2(l)/vec2(textureSize(small,0)); vec3 s=textureLod(small,uv,l).rgb; float w=1.;
  for(int i=0;i<16;i++){ float a=float(i)*2.39996, r=sqrt(float(i)+.7)*.6, g=exp(-r*r*.34);
    s+=textureLod(small,uv+vec2(cos(a),sin(a))*e*r,l).rgb*g; w+=g; } return s/w; }
void main(){ o=vec4(blur(.6)*.075+blur(2.)*.055+blur(3.3)*.04+blur(4.6)*.022,1.); }`],q=[m,`${c}in vec2 uv; out vec4 o;
uniform sampler2D light, glow; uniform float k, time, floorY, front, dim, flow, density, half_, enter;
uniform vec2 res, origin, along; uniform vec3 ball; uniform vec4 lens[4]; uniform float lit[4]; uniform int lenses;
${_}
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
  o=vec4(c+(grain(gl_FragCoord.xy)-.5)/255.,1.); }`];var X=e=>e?["Getting the code","Scanning","Double-checking","Writing the report"]:["Getting the code","Scanning","Writing the report"],C={mode:"ball",done:0,outcome:"running"};var g=[["look",418,446,1.15],["low",456,482,1],["faster",508,540,1.35],["medium",566,583,1.4],["high",590,607,1.8],["critical",622,672,1.7]],E=(()=>{let e=g.reduce((o,[,,,n])=>o+n,0),t=0;return g.map(([o,n,r,i])=>{let a=t/e;return t+=i,{level:o,from:n,to:r,start:a,end:t/e}})})(),v=405,p=690,l=(e,t,o,n,r)=>{let i=(e-o)*(e<o?n:r);return t*Math.exp(-.5*i*i)};function d(e){let t=l(e,.362,442,.0624,.0374)+l(e,1.056,599.8,.0264,.0323)+l(e,-.065,501.1,.049,.0382),o=l(e,.821,568.8,.0213,.0247)+l(e,.286,530.9,.0613,.0322),n=l(e,1.217,437,.0845,.0278)+l(e,.681,459,.0385,.0725);return[3.2406*t-1.5372*o-.4986*n,-.9689*t+1.8758*o+.0415*n,.0557*t-.204*o+1.057*n].map(r=>Math.max(r,0))}var S=[0,1,2].map(e=>{let t=0;for(let o=0;o<400;o++)t+=d(v+(p-v)*(o+.5)/400)[e]/400;return t}),Y=e=>d(e).map((t,o)=>t/S[o]);function V(e,t=1,o=0){let n=d(e),r=Math.max(...n),[i,a,s]=n.map(f=>{let u=f/r*(1-o)+o;return Math.round(255*(u<=.0031308?12.92*u:1.055*u**(1/2.4)-.055))});return`rgb(${i} ${a} ${s} / ${t})`}function K(e){let t=v,o=0;for(let n of E){let r=.08*(n.end-n.start);for(let[i,a]of[[n.from,n.start+r],[n.to,n.end-r]]){if(e<=i)return o+(a-o)*(e-t)/(i-t);t=i,o=a}}return o+(1-o)*(Math.min(e,p)-t)/(p-t)}var A={"tone-critical":"critical","tone-high":"high","tone-medium":"medium","tone-low":"low"};function k(e){let t=2166136261;for(let o=0;o<e.length;o++)t=Math.imul(t^e.charCodeAt(o),16777619);return t=Math.imul(t^t>>>15,2246822507),((t^t>>>13)>>>0)/4294967296}var z=(e,t)=>/ worth a look$/.test(e.title)?"look":/ to make it faster$/.test(e.title)?"faster":A[t.tone]??"low",D=e=>/(^\d+ problems? to fix| to make it faster| worth a look)$/.test(e.title);function j(e){return e.sections.filter(D).flatMap(t=>t.entries.map(o=>{let n=z(t,o),r=E.find(s=>s.level===n),i=o.where.map(s=>s.text).join(""),a=.04+.92*k(`${i} ${o.title}`);return{level:n,entry:o,x:r.start+(r.end-r.start)*a,nm:r.from+(r.to-r.from)*a}}))}export{P as a,B as b,X as c,C as d,E as e,v as f,p as g,Y as h,V as i,K as j,D as k,j as l,b as m,U as n,W as o,_ as p,I as q,$ as r,F as s,N as t,q as u};
