// Derive UV travel from straight bottom-facing strip edges in this exact geometry.
// No model-specific U/V assumption, guessed texture period or hidden game shader rule.
export function inferTrackUvMotion(geometry) {
  const p=geometry.getAttribute('position'),uv=geometry.getAttribute('uv'),index=geometry.index;
  if(!p||!uv)return null;
  geometry.computeBoundingBox();const box=geometry.boundingBox,limit=box.min.y+(box.max.y-box.min.y)*.22;
  const gradients=[[],[]],count=index?index.count:p.count;
  for(let i=0;i+2<count;i+=3){const triangle=[0,1,2].map(k=>index?index.getX(i+k):i+k);for(let j=0;j<3;j++){
    const a=triangle[j],b=triangle[(j+1)%3],dx=p.getX(b)-p.getX(a);
    if(Math.abs(dx)<.04||p.getY(a)>limit||p.getY(b)>limit||Math.abs(p.getY(b)-p.getY(a))>.08||Math.abs(p.getZ(b)-p.getZ(a))>.08)continue;
    gradients[0].push((uv.getX(b)-uv.getX(a))/dx);gradients[1].push((uv.getY(b)-uv.getY(a))/dx);
  }}
  const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  if(gradients[0].length<2)return null;
  const rates=gradients.map(median),axis=Math.abs(rates[0])>Math.abs(rates[1])?0:1;
  if(!Number.isFinite(rates[axis])||Math.abs(rates[axis])<.001)return null;
  return {axis:axis===0?'x':'y',uvPerMeter:rates[axis],edgeSamples:gradients[axis].length};
}
