// Isolated native hit-power arithmetic. These helpers do not select a live
// projectile branch, apply HP loss, model crew skills, or establish destruction.
const f = Math.fround;
function nonnegative(...values) {
  if (!values.every((x) => Number.isFinite(x) && x >= 0 && Number.isFinite(f(x))))
    throw Error("Invalid hit-power input");
}
function lookup(points, input) {
  if (!Number.isFinite(input)) throw Error("Invalid lookup input");
  if (!Array.isArray(points)) throw Error("Missing hit-power table");
  const p = points.map(([x,y]) => { nonnegative(x,y); return [f(x),f(y)]; });
  for (let i=1;i<p.length;i++) if (p[i][0]<=p[i-1][0]) throw Error("Unordered hit-power table");
  if (!p.length) return 0; // Native empty-table result; never treat a missing source as this case.
  const x=f(input);
  if(x<=p[0][0])return p[0][1];
  if(x>=p.at(-1)[0])return p.at(-1)[1];
  const index=p.findIndex(row=>row[0]>=x), [a,b]=p[index-1], [c,d]=p[index];
  return f(f(f(d-b)*f(f(x-a)*f(1/f(c-a))))+b);
}
export function energyHitPower({ mass, speed, table }) {
  nonnegative(mass,speed);
  const energy=f(f(f(speed)*f(speed))*f(0.5));
  const kinetic=f(energy*f(mass));
  if(!Number.isFinite(kinetic))throw Error("Hit energy overflow");
  return lookup(table,kinetic);
}
export function initializeHitPower({ mass, horizontal, vertical, override, table }) {
  nonnegative(mass, horizontal, override);
  if (!Number.isFinite(vertical) || !Number.isFinite(f(vertical)))
    throw Error("Invalid vertical velocity");
  if (f(override) > 0) return f(override);
  if (!Array.isArray(table)) throw Error("Missing hit-power table");
  if (table.length < 2) return lookup(table, 0);
  const horizontalSquared = f(f(horizontal) * f(horizontal));
  const verticalSquared = f(f(vertical) * f(vertical));
  const energy = f(f(f(mass) * f(0.5)) * f(horizontalSquared + verticalSquared));
  if (!Number.isFinite(energy)) throw Error("Hit energy overflow");
  return lookup(table, energy);
}
export function distanceHitPower({ basePower, distance, relativeVelocity = 0, relativeShift, table }) {
  nonnegative(basePower,distance);
  if (!Number.isFinite(relativeVelocity) || !Array.isArray(relativeShift) || relativeShift.length!==2)
    throw Error("Invalid relative velocity shift");
  nonnegative(...relativeShift);
  if(basePower===0)return 0;
  const [amount,limit]=relativeShift.map(f), velocity=f(relativeVelocity);
  let shift;
  if(velocity<=-limit)shift=-amount;
  else if(velocity>=limit)shift=amount;
  else {
    const denominator=f(limit-(-limit));
    shift=f(-amount+(Math.abs(denominator)>f(4e-19)
      ? f(f(f(amount-(-amount))*f(velocity-(-limit)))/denominator) : 0));
  }
  return f(lookup(table,f(f(distance)+shift))*f(basePower));
}
export function restrainHitPower({ power, available, effective, threshold, restrain }) {
  nonnegative(power,available,effective,threshold,restrain);
  const p=f(power), a=f(available), e=f(effective), t=f(threshold);
  if(a>=e)return p;
  let scaled=p;
  if(t>0){
    const ratio=f(a/e);
    let factor;
    if(t<=1){
      if(ratio<=t)factor=0;
      else if(ratio>=1)factor=1;
      else factor=f(f(ratio-t)/f(1-t));
    } else {
      // Preserve the native reversed-endpoint branch, even though normal
      // authored thresholds are below one.
      factor=ratio<=1?1:ratio>=t?0:f(1+f(f(ratio-1)*-1/f(t-1)));
    }
    scaled=f(p*factor);
  }
  return f(scaled*f(restrain));
}
