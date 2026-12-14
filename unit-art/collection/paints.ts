/** sRGB. Swatches double as material tile addresses. Keep indices stable when
 * extending the collection. All designs share this single sheet. */
export const enamel = {
  soot: 0x171b21, tyre: 0x303138, tread: 0x484441, iron: 0x393e3d,
  steel: 0x757d77, worn: 0xb9ac89, brass: 0xcc9040, nickel: 0xe9d5a1,
  undercoat: 0x3b4236, green: 0x676b49, moss: 0x81825c, sage: 0x92926a,
  darkOlive: 0x4c553e, laurel: 0x5d7050, fern: 0x889765, pea: 0xabb27b,
  earth: 0x76513b, hide: 0x975e32, ochre: 0xb48149, canvas: 0xc1a16d,
  linen: 0xe5cc98, ivory: 0xffedc3, rust: 0x934732, scarlet: 0xcf432b,
  glass: 0x1e3641, sky: 0x52737c, glint: 0xb5dae0, headlamp: 0xffdf83,
  owner: 0x3e83ab, gold: 0xffbd3f, teal: 0x318187, orange: 0xe98633,
  hull: 0x283645, navy: 0x394b60, cadet: 0x536579, ship: 0x748795,
  alloy: 0x97a8af, fog: 0xb8c6c7, bone: 0xe4ddc4, porcelain: 0xfbf4de,
  deck: 0xaf7950, teak: 0xd09c66, buff: 0xf3b24a, varnish: 0x805034,
  petrol: 0x345550, spruce: 0x426868, patina: 0x77968b, mist: 0xa2c2bf,
  boot: 0x422c26, belt: 0x664332, bootEdge: 0x785442, web: 0xa38754,
  plaid: 0x7d3731, denim: 0x445363, cloth: 0x767960, wool: 0x9b9973,
  hair: 0x382621, brows: 0x452f24, shade: 0xad6741, cheek: 0xe19663,
  skin: 0xefb57a, crease: 0x856548, silk: 0xe8c887, white: 0xfff9ea,
} as const;

export const pigment = Object.values(enamel) as number[];
export const P = Object.fromEntries(Object.keys(enamel).map((id, i) => [id, i])) as Record<keyof typeof enamel, number>;
