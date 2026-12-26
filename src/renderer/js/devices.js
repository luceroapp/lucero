// Lista de luces que manda el proceso principal.

// Pasa los datos nuevos a los objetos que ya están en uso, en vez de cambiarlos por otros. Los
// controles en pantalla guardan el objeto de su luz: si se lo cambiaran, seguirían escribiendo en
// el viejo y la pantalla mostraría el valor anterior al que se acaba de elegir.
export function mergeDevices(current, list) {
  return list.map((next) => {
    const dev = current.find((d) => d.uuid === next.uuid);
    if (!dev) return next;
    for (const key of Object.keys(dev)) if (!(key in next)) delete dev[key];
    return Object.assign(dev, next);
  });
}
