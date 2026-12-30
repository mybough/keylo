import fs from 'node:fs';
function parsePath(d){
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  const segs=[]; let i=0, cmd='', x=0,y=0, sx=0,sy=0;
  while(i<toks.length){
    let t=toks[i];
    if(/^[a-zA-Z]$/.test(t)){ cmd=t; i++; }
    if(cmd==='m'||cmd==='M'){ let nx=+toks[i++], ny=+toks[i++]; if(cmd==='m'){x+=nx;y+=ny;}else{x=nx;y=ny;} sx=x;sy=y; segs.push({c:'M',p:[x,y]}); cmd = cmd==='m'?'l':'L'; }
    else if(cmd==='c'||cmd==='C'){ let pts=[], bx=x, by=y; for(let k=0;k<3;k++){ let nx=+toks[i++], ny=+toks[i++]; if(cmd==='c'){ pts.push([bx+nx, by+ny]); } else { pts.push([nx,ny]); } } x=pts[2][0]; y=pts[2][1]; segs.push({c:'C',p:pts}); }
    else if(cmd==='l'||cmd==='L'){ let nx=+toks[i++], ny=+toks[i++]; if(cmd==='l'){x+=nx;y+=ny;}else{x=nx;y=ny;} segs.push({c:'L',p:[x,y]}); }
    else if(cmd==='z'||cmd==='Z'){ segs.push({c:'Z'}); x=sx; y=sy; }
    else { throw new Error('unhandled '+cmd+' '+t); }
  }
  return segs;
}
function emit(segs, fn){
  return segs.map(s=>{
    if(s.c==='Z') return 'Z';
    if(s.c==='M'){ const p=fn(...s.p); return `M${p[0].toFixed(2)} ${p[1].toFixed(2)}`; }
    if(s.c==='L'){ const p=fn(...s.p); return `L${p[0].toFixed(2)} ${p[1].toFixed(2)}`; }
    return 'C'+s.p.map(q=>{const p=fn(...q); return p[0].toFixed(2)+' '+p[1].toFixed(2);}).join(' ');
  }).join(' ');
}
function bbox(segs){ let xs=[],ys=[]; for(const s of segs){ if(s.p){ for(const q of (s.c==='M'||s.c==='L'?[s.p]:s.p)){ xs.push(q[0]); ys.push(q[1]); } } } return [Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)]; }
const gd = fs.readFileSync('vendor/clefs/GClef.svg','utf8').match(/<path d="([^"]+)"/)[1];
const gs = parsePath(gd);
console.log('G raw bbox', bbox(gs).map(v=>v.toFixed(2)).join(' '));
// G: scale to height 52, origin at bbox top-left
const gb = bbox(gs); const gScale = 52/(gb[3]-gb[2]);
const gp = emit(gs, (x,y)=>[(x-gb[0])*gScale, (y-gb[2])*gScale]);
// F: transform raw (path19) -> pt then normalize: use dots center (7758,3106) as anchor (0,0) for placement
const fd = fs.readFileSync('vendor/clefs/FClef.svg','utf8').match(/d="(M 1239[^"]+)"/)[1];
const fSegs = parsePath(fd);
const fS = 8/2700;
const fp = emit(fSegs, (x,y)=>[(x*4.588483-4898.431-7758)*fS, (y*4.575039-28736.72-3106)*fS]);
const gb2 = bbox(parsePath(gp)); const fb2 = bbox(parsePath(fp));
console.log('G norm bbox', gb2.map(v=>v.toFixed(1)).join(' '), 'len', gp.length);
console.log('F norm bbox (anchor=dots center)', fb2.map(v=>v.toFixed(1)).join(' '), 'len', fp.length);
fs.writeFileSync('vendor/clefs/gclef.path.txt', gp);
fs.writeFileSync('vendor/clefs/fclef.path.txt', fp);
// calibration svg
const tops=[40,160,280];
let s = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420"><rect width="640" height="420" fill="white"/><g stroke="#111" stroke-width="0.9">`;
for (const top of tops) { for(let i=0;i<5;i++) s += `<line x1="40" y1="${top+i*8}" x2="600" y2="${top+i*8}"/>`; for(let i=0;i<9;i++) s += `<line x1="${60+i*60}" y1="${top}" x2="${60+i*60}" y2="${top+32}" stroke="#ddd" stroke-width="0.4"/>`; }
s += `</g>`;
// treble: candidate anchors y=27,29,31,33 (glyph y of G4 line), x=50
const anchors=[27,29,31,33];
tops.forEach((top,k)=>{ s += `<path d="${gp}" fill="#111" transform="translate(52 ${top+24-anchors[k]})"/>`; });
// bass: F3 line = top+16, anchor at (100, top+16)
tops.forEach((top,k)=>{ s += `<path d="${fp}" fill="#111" transform="translate(${110+k*8} ${top+16})"/>`; });
s += `</svg>`;
fs.writeFileSync('vendor/clefs/calib.svg', s);
