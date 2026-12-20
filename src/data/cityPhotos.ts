/**
 * One free-licensed photo per ready city (the lead image of its Wikipedia
 * article, from Wikimedia Commons), for the home screen's hero and city tiles.
 * Each photo credits its author and license and links to its Commons page.
 */
export interface CityPhoto {
  uri: string;
  /** "Photo: Deensel · CC BY 2.0" */
  credit: string;
  /** Commons page with the author and license. */
  page: string;
}

interface Entry {
  names: string[];
  file: string;
  /** Commons storage folder (from the MD5 of the file name), for upload.wikimedia.org links. */
  dir: string;
  author: string;
  license: string;
}

const PHOTOS: Entry[] = [
  { names: ["Vienna", "Wien"], file: "Palais_Schwarzenberg_Wien_Sept_2020_1.jpg", dir: "5/55", author: "Kasa Fue", license: "CC BY-SA 4.0" },
  { names: ["Chicago"], file: "Chicago_River_ferry_b.jpg", dir: "a/a5", author: "John Picken, edited by Georgfotoart", license: "CC BY 2.0" },
  { names: ["Mexico City", "Ciudad de México"], file: "Sobrevuelos_CDMX_HJ2A4913_(25514321687)_(cropped).jpg", dir: "4/4f", author: "Gobierno CDMX", license: "CC0" },
  { names: ["Montreal", "Montréal"], file: "Montreal,_Quebec_skyline.jpg", dir: "9/9f", author: "Quintin Soloviev", license: "CC BY 4.0" },
  { names: ["Greater London", "London"], file: "London_Skyline_(125508655).jpeg", dir: "6/67", author: "Ilya Grigorik", license: "CC BY-SA 3.0" },
  { names: ["New York", "New York City"], file: "View_of_Empire_State_Building_from_Rockefeller_Center_New_York_City_dllu_(cropped).jpg", dir: "7/7a", author: "Dllu", license: "CC BY-SA 4.0" },
  { names: ["Vancouver"], file: "Skyline_of_Vancouver,_Canada.jpg", dir: "3/33", author: "Quintin Soloviev", license: "CC BY 4.0" },
  { names: ["Toronto"], file: "Toronto_Skyline_from_Snake_Island,_September_11_2026_(01).jpg", dir: "8/8b", author: "Dillan Payne", license: "CC BY-SA 4.0" },
  { names: ["Porto"], file: "Puente_Don_Luis_I,_Oporto,_Portugal,_2012-05-09,_DD_13.JPG", dir: "e/e5", author: "Diego Delso", license: "CC BY-SA 3.0" },
  { names: ["Barcelona"], file: "Evening_light_over_Barcelona.jpg", dir: "a/a6", author: "M McBey", license: "CC BY 2.0" },
  { names: ["Kyoto"], file: "Kiyomizu-dera,_Kyoto,_November_2016_-02.jpg", dir: "a/ae", author: "Martin Falbisoner", license: "CC BY-SA 4.0" },
  { names: ["Rome", "Roma"], file: "Rom_(IT),_Kolosseum_--_2024_--_0610.jpg", dir: "c/c7", author: "Anil Öztas", license: "CC BY 4.0" },
  { names: ["Prague", "Praha"], file: "Prague_(6365119737).jpg", dir: "a/a7", author: "Moyan Brenn", license: "CC BY 2.0" },
  { names: ["Madrid"], file: "Madrid_-_Sky_Bar_360º_(Hotel_Riu_Plaza_España),_vistas_19.jpg", dir: "1/14", author: "Zarateman", license: "CC0" },
  { names: ["Berlin"], file: "Museumsinsel_Berlin_Juli_2021_1_(cropped)_b.jpg", dir: "f/f7", author: "Kasa Fue, edited by Georgfotoart", license: "CC BY-SA 4.0" },
  { names: ["Paris"], file: "La_Tour_Eiffel_vue_de_la_Tour_Saint-Jacques,_Paris_août_2014_(2).jpg", dir: "4/4b", author: "Yann Caradec", license: "CC BY-SA 2.0" },
  { names: ["Lisbon", "Lisboa"], file: "Lisbon_(36831596786)_(cropped).jpg", dir: "4/41", author: "Deensel", license: "CC BY 2.0" },
  { names: ["Key West"], file: "Southernmost_point_buoy,_NE_view.jpg", dir: "3/37", author: "Radomianin", license: "CC BY-SA 4.0" },
];

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const BY_NAME = new Map(PHOTOS.flatMap((e) => e.names.map((n) => [norm(n), e] as const)));

/** Wikimedia's image server, at a width it keeps ready (500 or 960 px). */
export function commonsThumb(file: string, dir: string, width: 500 | 960): string {
  const name = encodeURIComponent(file.replace(/ /g, '_')).replace(/%2C/g, ',');
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${dir}/${name}/${width}px-${name}`;
}

export function cityPhoto(name: string | undefined, width: 500 | 960 = 960): CityPhoto | undefined {
  const e = name ? BY_NAME.get(norm(name)) : undefined;
  if (!e) return undefined;
  return {
    uri: commonsThumb(e.file, e.dir, width),
    credit: `Photo: ${e.author} · ${e.license}`,
    page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(e.file.replace(/ /g, '_'))}`,
  };
}

/** A ready city to show on the home screen before one is picked: changes each day. */
export function cityOfTheDay(date: string): { name: string; photo: CityPhoto } {
  const n = date.split('-').reduce((a, b) => a * 31 + Number(b), 7);
  const e = PHOTOS[Math.abs(n) % PHOTOS.length];
  return { name: e.names[0] === 'Greater London' ? 'London' : e.names[0], photo: cityPhoto(e.names[0])! };
}
