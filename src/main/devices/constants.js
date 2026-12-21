// Identificadores USB que reconoce SyncLight (extraídos de su código).
// Para soportar un controlador nuevo, agregalo acá y en manager.js.

module.exports = {
  LIGHT: { vid: 0x1a86, pid: 0xfe07 }, // tira cableada por HID (interfaz 0)
  CDC: { vid: 0x1a86, pid: 0xfe0c }, // tira cableada por puerto serie (115200 baudios)
  KEYBOARD: { vid: 0x145f, pid: 0x0339 }, // teclado (interfaz 2)
  MOUSE: { vid: 0x145f, pid: 0x0377 }, // mouse (interfaz 2)
  BLE: { vid: 0xffaa, pid: 0x5555 }, // adaptador USB->BLE de un solo dispositivo (interfaz 2)
  DONGLE: { vid: 0xffaa, pid: 0x5656 }, // dongle con varios dispositivos BLE hijos (interfaz 2)

  MANUFACTURER: 'ROBOBLOQ',

  // ID que devuelve el firmware cuando no pudo leer su información (respuesta "vacía").
  UNKNOWN_ID: '040404',

  // Productos a los que SyncLight no les aplica la "optimización de energía USB".
  NO_COMPRESSION_IDS: ['000b00', '00000100', '00000101', '00000102', '00000103', '00000104', '00000105'],

  // Teclado: grilla de 21x6 celdas; estas celdas no tienen tecla y se descartan.
  KEYBOARD_GRID: { cols: 21, rows: 6 },
  KEYBOARD_SKIP_INDICES: [1, 17, 18, 19, 20, 79, 80, 81, 101, 102, 110, 112, 113, 114, 115, 116, 125],
};
