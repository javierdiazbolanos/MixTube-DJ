import type { CamelotKey, MusicStyle, Track } from '../lib/mixtube/types';

export const STAGE_BACKDROP_IMAGE = '/src/assets/images/stage_backdrop_studio_1796098118904.jpg';

export const STYLE_FALLBACK_ART: Record<MusicStyle, string> = {
  'House & Dance': '/src/assets/images/cover_house_groove_1796098116964.jpg',
  'Latino & Reggaetón': '/src/assets/images/cover_latin_pulse_1796098116172.jpg',
  'Pop & Hits': '/src/assets/images/cover_latin_pulse_1796098116172.jpg',
  'Synthwave & Chill': '/src/assets/images/cover_synth_horizon_1796098117726.jpg',
  'Techno & Club': '/src/assets/images/cover_house_groove_1796098116964.jpg',
  'Rock Clásico': '/src/assets/images/cover_synth_horizon_1796098117726.jpg',
};

export const MUSIC_STYLES: MusicStyle[] = [
  'House & Dance',
  'Latino & Reggaetón',
  'Pop & Hits',
  'Synthwave & Chill',
  'Techno & Club',
  'Rock Clásico',
];

/**
 * Paquetes de búsquedas rotativas por estilo (orientados a sencillos oficiales, nunca mega-mixes de 2h)
 * para que AutoMix pueda abastecer eventos largos sin repetir canciones.
 */
export const STYLE_SEARCH_QUERY_PACKS: Record<MusicStyle, string[]> = {
  'House & Dance': [
    'vocal house dance anthem official music video',
    'french house nu disco single official video',
    'tropical house dance hit official video',
    'progressive house club anthem official music video',
    'electro house dance single official video',
  ],
  'Latino & Reggaetón': [
    'reggaeton hits video oficial',
    'musica latina bailable fiesta video oficial',
    'pop latino urbano exito video oficial',
    'salsa merengue bachata fiesta video oficial',
    'latin dance club hit official video',
  ],
  'Pop & Hits': [
    'dance pop hit official music video',
    'upbeat pop party anthem official video',
    'disco pop funk single official music video',
    'electropop chart hit official video',
    'pop classics dancefloor official music video',
  ],
  'Synthwave & Chill': [
    'synthwave retrowave song official music video',
    'dreamwave outrun electronic single video',
    'chillwave indie electronic official music video',
    'nu disco retro synth pop official video',
  ],
  'Techno & Club': [
    'melodic techno single official music video',
    'trance dance classic official music video',
    'deep tech house track official video',
    'electronic club anthem official music video',
  ],
  'Rock Clásico': [
    'classic rock anthem official music video',
    '80s rock hit official music video',
    '90s rock classics official music video',
    'arena rock greatest hits official video',
  ],
};

export const STYLE_SEARCH_QUERIES: Record<MusicStyle, string> = {
  'House & Dance': STYLE_SEARCH_QUERY_PACKS['House & Dance'][0],
  'Latino & Reggaetón': STYLE_SEARCH_QUERY_PACKS['Latino & Reggaetón'][0],
  'Pop & Hits': STYLE_SEARCH_QUERY_PACKS['Pop & Hits'][0],
  'Synthwave & Chill': STYLE_SEARCH_QUERY_PACKS['Synthwave & Chill'][0],
  'Techno & Club': STYLE_SEARCH_QUERY_PACKS['Techno & Club'][0],
  'Rock Clásico': STYLE_SEARCH_QUERY_PACKS['Rock Clásico'][0],
};

function makeTrack(
  videoId: string,
  artist: string,
  title: string,
  style: MusicStyle,
  bpm: number,
  camelotKey: CamelotKey,
  durationSec: number,
  album: string,
  year: string,
  channel?: string,
): Track {
  return {
    id: `yt-${videoId}`,
    videoId,
    title,
    artist,
    channel: channel || `${artist} Official`,
    album,
    year,
    style,
    bpm,
    camelotKey,
    durationSec,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    fallbackArt: STYLE_FALLBACK_ART[style],
  };
}

export const CURATED_TRACKS: Track[] = [
  // House & Dance
  makeTrack('FGBhQbmPwH8', 'Daft Punk', 'One More Time', 'House & Dance', 123, '10B', 321, 'Discovery', '2001', 'Daft Punk'),
  makeTrack('L93-7vRfxNs', 'Daft Punk', 'Around The World', 'House & Dance', 121, '8A', 242, 'Homework', '1997', 'Daft Punk'),
  makeTrack('IcrbM1l_BoI', 'Avicii', 'Wake Me Up', 'House & Dance', 124, '10A', 272, 'True', '2013', 'AviciiOfficialVEVO'),
  makeTrack('1y6smkh6c-0', 'Swedish House Mafia', "Don't You Worry Child", 'House & Dance', 129, '10A', 333, 'Until Now', '2012', 'SHMVEVO'),
  makeTrack('gCYcHz2k5x0', 'Martin Garrix', 'Animals', 'House & Dance', 128, '11A', 192, 'Gold Skies', '2013', 'Spinnin Records'),
  makeTrack('ebXbLfLACGM', 'Calvin Harris', 'Summer', 'House & Dance', 128, '10B', 234, 'Motion', '2014', 'CalvinHarrisVEVO'),
  makeTrack('JRfuAukYTKg', 'David Guetta ft. Sia', 'Titanium', 'House & Dance', 126, '5A', 246, 'Nothing but the Beat', '2011', 'David Guetta'),
  makeTrack('kOkQ4T5WO9E', 'Calvin Harris & Rihanna', 'This Is What You Came For', 'House & Dance', 124, '8A', 239, 'Single', '2016', 'CalvinHarrisVEVO'),

  // Latino & Reggaetón
  makeTrack('kJQP7kiw5Fk', 'Luis Fonsi ft. Daddy Yankee', 'Despacito', 'Latino & Reggaetón', 89, '10A', 282, 'Vida', '2017', 'LuisFonsiVEVO'),
  makeTrack('wnJ6LuUFpMo', 'J Balvin & Willy William', 'Mi Gente', 'Latino & Reggaetón', 105, '10A', 186, 'Vibras', '2017', 'jbalvinVEVO'),
  makeTrack('OSUxrSe5GbI', 'Daddy Yankee', 'Con Calma', 'Latino & Reggaetón', 94, '9A', 211, 'Single', '2019', 'Daddy Yankee'),
  makeTrack('pRpeEdMmmQ0', 'Shakira', 'Waka Waka (This Time for Africa)', 'Latino & Reggaetón', 127, '10B', 211, 'Sale el Sol', '2010', 'shakiraVEVO'),
  makeTrack('NUsoVlDFqZg', 'Enrique Iglesias', 'Bailando', 'Latino & Reggaetón', 91, '9B', 286, 'Sex and Love', '2014', 'EnriqueIglesiasVEVO'),
  makeTrack('7zp1TbLFPp8', 'Don Omar ft. Lucenzo', 'Danza Kuduro', 'Latino & Reggaetón', 130, '8B', 236, 'Meet the Orphans', '2010', 'DonOmarVEVO'),

  // Pop & Hits
  makeTrack('4NRXx6U8ABQ', 'The Weeknd', 'Blinding Lights', 'Pop & Hits', 171, '4A', 263, 'After Hours', '2020', 'TheWeekndVEVO'),
  makeTrack('OPf0YbXqDm0', 'Mark Ronson ft. Bruno Mars', 'Uptown Funk', 'Pop & Hits', 115, '7A', 270, 'Uptown Special', '2014', 'MarkRonsonVEVO'),
  makeTrack('TUVcZfQe-Kw', 'Dua Lipa', 'Levitating', 'Pop & Hits', 103, '10A', 230, 'Future Nostalgia', '2020', 'Dua Lipa'),
  makeTrack('ZbZSe6N_BXs', 'Pharrell Williams', 'Happy', 'Pop & Hits', 160, '4A', 240, 'G I R L', '2013', 'PharrellWilliamsVEVO'),
  makeTrack('fRh_vgS2dFE', 'Justin Bieber', 'Sorry', 'Pop & Hits', 100, '5A', 206, 'Purpose', '2015', 'JustinBieberVEVO'),
  makeTrack('nfWlot6h_JM', 'Taylor Swift', 'Shake It Off', 'Pop & Hits', 160, '9B', 242, '1989', '2014', 'TaylorSwiftVEVO'),

  // Synthwave & Chill
  makeTrack('MV_3Dpw-BRY', 'Kavinsky', 'Nightcall', 'Synthwave & Chill', 91, '8A', 258, 'OutRun', '2010', 'Kavinsky'),
  makeTrack('4xDzrJKXOOY', 'Lofi Girl', 'Synthwave Radio — Chill Beats', 'Synthwave & Chill', 96, '8A', 300, 'Live Sessions', '2024', 'Lofi Girl'),
  makeTrack('rDBbaGCCIhk', 'The Midnight', 'Sunset', 'Synthwave & Chill', 108, '9B', 284, 'Endless Summer', '2016', 'The Midnight'),
  makeTrack('dX3k_QDnzHE', 'M83', 'Midnight City', 'Synthwave & Chill', 105, '10A', 244, "Hurry Up, We're Dreaming", '2011', 'M83'),
  makeTrack('z0NfI2NeDHI', 'Gunship', 'Tech Noir', 'Synthwave & Chill', 110, '9A', 298, 'GUNSHIP', '2015', 'GUNSHIPMUSIC'),

  // Techno & Club
  makeTrack('y6120QOlsfU', 'Darude', 'Sandstorm', 'Techno & Club', 136, '10A', 233, 'Before the Storm', '1999', 'Darude'),
  makeTrack('gGdGFtwCNBE', 'Eric Prydz', 'Opus', 'Techno & Club', 126, '11A', 290, 'Opus', '2015', 'Eric Prydz'),
  makeTrack('PSYxT9GM0fQ', 'Paul Kalkbrenner', 'Sky and Sand', 'Techno & Club', 124, '9A', 240, 'Berlin Calling', '2008', 'Paul Kalkbrenner'),
  makeTrack('KRAMNWzfjcg', 'Bicep', 'Glue', 'Techno & Club', 130, '8A', 270, 'Bicep', '2017', 'Ninja Tune'),
  makeTrack('2vjPBrBU-TM', 'Faithless', 'Insomnia', 'Techno & Club', 127, '10A', 214, 'Reverence', '1995', 'Faithless'),

  // Rock Clásico
  makeTrack('fJ9rUzIMcZQ', 'Queen', 'Bohemian Rhapsody', 'Rock Clásico', 72, '6B', 355, 'A Night at the Opera', '1975', 'Queen Official'),
  makeTrack('v2AC41dglnM', 'AC/DC', 'Thunderstruck', 'Rock Clásico', 134, '12B', 293, 'The Razors Edge', '1990', 'acdcVEVO'),
  makeTrack('djV11Xbc914', 'a-ha', 'Take On Me', 'Rock Clásico', 169, '11B', 244, 'Hunting High and Low', '1985', 'a-ha'),
  makeTrack('btPJPFnesV4', 'Survivor', 'Eye Of The Tiger', 'Rock Clásico', 109, '5A', 245, 'Eye of the Tiger', '1982', 'SurvivorVEVO'),
  makeTrack('1w7OgIMMRc4', "Guns N' Roses", "Sweet Child O' Mine", 'Rock Clásico', 125, '10B', 302, 'Appetite for Destruction', '1987', 'GunsNRosesVEVO'),
];

export const INITIAL_DECK_A_TRACK: Track = CURATED_TRACKS[0];
export const INITIAL_DECK_B_TRACK: Track = CURATED_TRACKS[1];
