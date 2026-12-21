// Valores por defecto de la configuración global y de cada dispositivo.
const catalog = require('./devices/catalog');

const SETTINGS = {
  fps: 30, // cuadros por segundo de sincronización y efectos
  compression: true, // optimización de energía USB (R+G+B <= 255)
  turnOffOnLock: true, // apagar al bloquear la PC o suspender
  turnOffOnExit: true, // apagar al cerrar Lucero o apagar la PC
  startWithWindows: false,
  startHidden: true, // al iniciar con Windows, arrancar en la bandeja
  showVirtual: false, // dispositivo virtual para pruebas
  importedSyncLight: false,
  // Mi setup: tamaño del monitor cuando no hay una tira que lo diga (pulgadas).
  wall: { monitorInches: 24 },
  // Productos propios ("Otro producto"): forma, medidas y lados con conector.
  customProducts: [],
  // Reacciones: destellos encima de lo que muestren las luces (ver src/renderer/js/reactions.js).
  // Horarios: ver src/main/schedule.js.
  schedules: [],
  // Experimental: permite guardar horarios en las luces MELK (ver docs/FUNCIONES_MELK.md).
  // Apagado, no se les manda ni la hora ni ningún horario.
  lightSchedules: false,
  reactions: {
    intensity: 100,
    rocketLeague: { enabled: false, goalFor: true, goalAgainst: true, demolished: true, demolish: false },
    screen: { hit: false, blast: false, sensitivity: 50 },
    colors: { demolished: '#ff1a1a', demolish: '#ffb547', hit: '#ff1a1a', blast: '#ffffff' },
    devices: {}, // uuid -> false: esa luz no reacciona
  },
};

// Modos:
//   off       apagado
//   color     color fijo (lo resuelve el firmware)
//   screen    sincronizar con la pantalla (Lucero manda los colores)
//   software  efectos de Lucero (carpeta src/renderer/effects)
//   music     efectos de Lucero que reaccionan al audio de la PC
//   effect    efectos dinámicos del firmware (1..7)
//   rhythm    efectos de ritmo del firmware (micrófono del controlador o audio de la PC)
//   external  lo maneja el botón físico del controlador
function deviceConfig(dev) {
  const info = dev.info;
  const product = catalog.product(info.id);
  return {
    name: product ? product.name : info.name || 'Luz',
    mode: 'color',
    color: '#0040ff',
    brightness: 80,
    effect: { index: 0, speed: 50 },
    rhythm: { index: 0, source: 'mic', sensitivity: 50 },
    software: { id: 'arcoiris', params: {} },
    music: { id: 'espectro', params: {} },
    screen: {
      displayId: null, // null = pantalla principal
      area: 'edge', // edge = borde de la pantalla, center = zona central
      depth: 0.15, // cuánto "entra" la muestra desde el borde (0..0.5)
      smoothing: 0.35, // 0 = instantáneo (juegos) ... 0.9 = muy suave (películas)
      saturation: 1.2,
      blackThreshold: 18,
      letterbox: true, // ignorar barras negras de películas
    },
    layout: {
      location: info.location || 1, // 1 detrás del monitor, 2 arriba, 3 abajo, 4 izq, 5 der, 6 izq+der, 7 promedio, 8 promedio izq/der
      edges: info.edgeNumber === 4 ? 4 : 3,
      direction: info.installationMethod ? 1 : 0, // 0: empieza abajo-izquierda; 1: empieza abajo-derecha
      auto: true, // LEDs por borde según el catálogo
      counts: null,
    },
    lampsAmount: info.lampsAmount || 0,
    displaySize: info.displaySize || 24,
    wireMap: info.wireMap || 'RGB',
    calibration: { r: 255, g: 255, b: 255 },
    autoOff: { enabled: false, minutes: 5 },
    white: { mode: 1, value: 0 },
    // Luces que se arman con piezas (paneles, barras): qué producto es y dónde está cada pieza
    // en la pared, en mm desde el centro del monitor (ver src/renderer/js/products.js).
    product: null, // { id }
    setup: { pieces: [] }, // [{ x, y, rot }]
  };
}

module.exports = { SETTINGS, deviceConfig };
