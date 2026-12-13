/** Model attitude on all three wheels. The flight rig levels the airframe
 * around its centre, keeping the propeller axes on the engine bearings. */
export function groundPitch(family:string,level:number) {
  switch(family) {
    case 'light-fighter':return level<=3?.191:level<=5?.204:.213;
    case 'medium-bomber':return level<3?.149:.173;
    case 'heavy-bomber':return level<5?.106:.122;
    default:return 0;
  }
}
