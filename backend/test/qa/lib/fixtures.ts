/**
 * Fixture biner sintetis untuk suite QA.
 *
 * Tidak ada berkas gambar di repo: JPEG/PNG dibuat dari byte yang ditanam di
 * bawah (sepatu abu-abu sederhana dan kotak biru), sisanya teks biasa. Cukup
 * untuk menguji pipeline unggah, sniffing MIME, dan penolakan berkas non-gambar
 * tanpa bergantung pada file eksternal.
 */

const JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJC'
  'YxJx8fLT0tMTU3Ojo6Iys/RD84QzQ5Ojf/2wBDAQoKCg0MDRoPDxo3JR8lNzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3'
  'Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzf/wAARCACgAKADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAA'
  'AAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0Kx'
  'wRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhI'
  'WGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP0'
  '9fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAx'
  'EEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RV'
  'VldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyM'
  'nK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD0WiiiqAKKKKACiiigAooooAKKKKAC'
  'iiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKxvFGrtpVkvkY+0TEqmR90Dq3pxkce/ek3ZXY0ruxc'
  '1LVbLTUzdTAPjKxryzdeg/DqeKwp/GsKuBb2UjpjkyOEOfoAa413aR2d2LOxyzMckn1NNrndVvY2VNdTsofG0Z'
  'kAmsXSPuyShiPwIH8629M1yw1PCwS7ZT/wAspPlbv09emeM15lRQqsluDproevUVznhDWpL+N7S6bdPEoKuc5d'
  'enPuOOe+fqa6Ot4tNXRi1Z2CiiiqEFFFFABRRRQAUUUUAFFFFABXJ/8JNe/wDPK3/75b/GusrzisK0mrWNqUU7'
  '3Nv/AISa9/55W/8A3y3+NZPiDULjVEhaVIx5O7GwHvj1PtUVFYOcnuzVQitjIoq/LaI2Snyn07VXa0lB4Ab6Gi'
  '47EFFTi1mJwVA9yamis1HMhyfQdKLhYsaBdzafcPcwqhLIU+cEgjIPr7Vu/wDCTXv/ADyt/wDvlv8AGsQAAYHA'
  'ooU5LZg4J7m3/wAJNe/88rf/AL5b/Guns5WntIJXADSRqxA6ZIzXntd9pn/IOtf+uKfyFbUZNt3MasUloWaKKK'
  '6DEKKKKACiiigAooooAK84r0evOK56/Q3o9QooornNwooooAKKKKACiiigArvtM/5B1r/1xT+Qrga77TP+Qda/'
  '9cU/kK3obsxrbIs0UUV0nOFFFFABRRRQBQ1TWdP0nyv7QuPJ83Oz5GbOMZ6A+oqh/wAJjoH/AD//APkGT/4msH'
  '4pf8wz/tr/AOyVwdYyqNOxrGCauetf8JjoH/P/AP8AkGT/AOJrlq46tP8Atq5/uQ/kf8aym3I0glE3qKwf7auf'
  '7kP5H/Gj+2rn+5D+R/xrPlZd0b1FYP8AbVz/AHIfyP8AjR/bVz/ch/I/40crC6N6isH+2rn+5D+R/wAaP7auf7'
  'kP5H/GjlYXRvUVg/21c/3IfyP+NH9tXP8Ach/I/wCNHKwujerpLTxXoltawwTXu2WKNUdfKc4IGCPu157/AG1c'
  '/wByH8j/AI1nyuZZHkbGWYsce9XBuJM0pHq//CY6B/z/AP8A5Bk/+Jq5pmv6Zqs7QWF15sqoXK+Wy8ZAzyB6iv'
  'Ga634af8h2f/r1b/0NK2jUbdjJwSVz0uiiitjIKKKKAOD+KX/MM/7a/wDslcHXefFL/mGf9tf/AGSuDrmqfEbw'
  '+EKKKKgsKKKKACiiigAooooAKKKKACiiigArrfhp/wAh2f8A69W/9DSuSrrfhp/yHZ/+vVv/AENKqHxImWx6XR'
  'RRXUc4UUUUAcH8Uv8AmGf9tf8A2SuDrvPil/zDP+2v/slcHXNU+I3h8IUUUVBYUUUUAFFFFABRRRQAUUUUAFFF'
  'FABXW/DT/kOz/wDXq3/oaVyVdb8NP+Q7P/16t/6GlVD4kTLY9LooorqOcKKKKAOD+KX/ADDP+2v/ALJXB13nxS'
  '/5hn/bX/2SuDrmqfEbw+EKKKKgsKKKKACiiigAooooAKKKKACiiigArrfhp/yHZ/8Ar1b/ANDSuSrrfhp/yHZ/'
  '+vVv/Q0qofEiZbHpdFFFdRzhRRRQBk6/4ftNd8j7XJOnkbtvlMBndjOcg+grI/4V9pP/AD8X3/faf/E11tFS4p'
  'jUmjkv+FfaT/z8X3/faf8AxNH/AAr7Sf8An4vv++0/+JrraKXJHsPmZyX/AAr7Sf8An4vv++0/+Jo/4V9pP/Px'
  'ff8Afaf/ABNdbRRyR7BzM5L/AIV9pP8Az8X3/faf/E0f8K+0n/n4vv8AvtP/AImutoo5I9g5mcl/wr7Sf+fi+/'
  '77T/4mj/hX2k/8/F9/32n/AMTXW0UckewczOS/4V9pP/Pxff8Afaf/ABNH/CvtJ/5+L7/vtP8A4mutoo5I9g5m'
  'cl/wr7Sf+fi+/wC+0/8AiaP+FfaT/wA/F9/32n/xNdbRRyR7BzM5L/hX2k/8/F9/32n/AMTWjofhex0S7e5tJb'
  'h3eMxkSspGCQewHpW5RTUUhczCiiiqEFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFAH/'
  '2Q==';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAl0lEQVR4nO3asQ2EUADDUGMxDBXzMQLzUTHGH4'
  'ENaK4An3htmkhpM40xKJM4iZM4iZM4iZM4iZO4+T5e95MXOLblbxeQOImTOImTOImTOImTOImTOImTOImTOImT'
  'OImTOImTOImTOImTOImTOImTOImTOImTOImTOImTOImTOImTOImTuOm7XT5M4iRO4iRO4iTOpwv86gJYtQkhyd'
  'EbvgAAAABJRU5ErkJggg==';

export interface QaFixture {
  /** Nama berkas seperti yang dikirim klien. */
  name: string;
  mime: string;
  bytes: Uint8Array<ArrayBuffer>;
}

function decode(base64: string): Uint8Array<ArrayBuffer> {
  const buffer = Buffer.from(base64, 'base64');
  const copy = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(copy).set(buffer);
  return new Uint8Array(copy);
}

function encode(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const copy = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(copy).set(encoded);
  return new Uint8Array(copy);
}

/** Foto sepatu sintetis (JPEG, ±3 KB) — "sneakers_leather_dirty.jpg". */
export const shoePhoto: QaFixture = {
  name: 'sneakers_leather_dirty.jpg',
  mime: 'image/jpeg',
  bytes: decode(JPEG_BASE64),
};

/** Gambar kecil (PNG) untuk avatar / banner / merchandise. */
export const tinyPng: QaFixture = {
  name: 'qa_image.png',
  mime: 'image/png',
  bytes: decode(PNG_BASE64),
};

/** Berkas non-gambar: harus ditolak dengan 415 `unsupported_media_type`. */
export const pdfDocument: QaFixture = {
  name: 'sepatu_test.pdf',
  mime: 'application/pdf',
  bytes: encode('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%EOF\n'),
};

/** Berkas teks biasa: juga non-gambar. */
export const textDocument: QaFixture = {
  name: 'catatan.txt',
  mime: 'text/plain',
  bytes: encode('catatan.txt - bukan gambar sepatu\n'),
};

/** "Foto nota" sintetis untuk AI parse (JPEG yang sama). */
export const receiptPhoto: QaFixture = { ...shoePhoto, name: 'nota_001.jpg' };

export function toFile(fixture: QaFixture, fieldName = 'image'): File {
  return new File([fixture.bytes], fixture.name, { type: fixture.mime });
}

/** FormData dengan satu berkas + field teks opsional. */
export function formWith(fixture: QaFixture, fields: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set('image', toFile(fixture));
  return form;
}
