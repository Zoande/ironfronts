/** Use the same shortest turn, eased yaw and linear leg as the model shader. */
export function turnDelta(from:number,to:number):number {
  return Math.atan2(Math.sin(to-from),Math.cos(to-from));
}
export function displayedYaw(from:number,to:number,elapsed:number):number {
  const t=Math.max(0,Math.min(1,elapsed/.42));
  return from+turnDelta(from,to)*t*t*(3-2*t);
}
export function displayedPosition(record:Float32Array,offset:number,elapsed:number) {
  const span=record[offset+14];
  const t=span>0?Math.max(0,Math.min(1,elapsed/span)):0;
  return {x:record[offset]+(record[offset+12]-record[offset])*t,
    z:record[offset+1]+(record[offset+13]-record[offset+1])*t};
}
