// Public retail prices set by Jacare Store. Keep these independent from wholesale cost,
// supplier plan names, stock, and the checkout catalogue.
const retail = {
  netflix: [
    ['Perfil', null, 1, 'm', 45],
    ['Cuenta completa', null, null, null, 200],
  ],
  disney: [
    ['Acceso', 'Estándar', 1, 'm', 25],
    ['Acceso', 'Premium', 1, 'm', 40],
    ['Cuenta completa', null, 1, 'm', 140],
  ],
  max: [
    ['Perfil', 'Estándar', 1, 'm', 20],
    ['Perfil', 'Platino', 1, 'm', 30],
    ['Cuenta completa', null, 1, 'm', 45],
  ],
  prime: [
    ['Acceso', null, 1, 'm', 25],
    ['Acceso', null, 2, 'm', 40],
  ],
  crunchyroll: [
    ['Acceso', null, 15, 'd', 20],
    ['Acceso', null, 1, 'm', 25],
    ['Cuenta completa', null, 12, 'm', 80],
  ],
  'apple-tv': [['Cuenta completa', null, 3, 'm', 55]],
  paramount: [
    ['Perfil', 'Estándar', 1, 'm', 30],
    ['Perfil', 'Premium', 1, 'm', 30],
  ],
  directv: [
    ['Perfil', 'Liga 1 Max no exclusivo', 1, 'm', 65],
    ['Perfil', 'Liga 1 Max exclusivo', 1, 'm', 90],
  ],
  'flujo-tv': [['Acceso para 3 dispositivos', null, 1, 'm', 30]],
  spotify: [
    ['Perfil', null, 1, 'm', 60],
    ['Cuenta completa', null, 2, 'm', 70],
  ],
  youtube: [['Acceso', null, 1, 'm', 30], ['Acceso', null, 3, 'm', 90]],
  tidal: [['Acceso', null, 1, 'm', 15]],
  'android-video-apps': [
    ['Android para celular', null, null, 'once', 75],
    ['Android para TV y celular', null, null, 'once', 95],
  ],
};

export const retailServiceIds = Object.keys(retail);

export function retailPlans(id) {
  return (Object.hasOwn(retail, id) ? retail[id] : []).map(
    ([type, tier, value, unit, priceBob]) => ({
      type, tier, value, unit, priceBob, warranty:'unknown', renewal:'unknown',
    }),
  );
}
