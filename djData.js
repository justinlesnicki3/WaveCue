// Colors for the genre browse cards on the Search screen (the cards also show a few of the
// genre's DJ pictures). The app ships no photos of DJs: see services/djPictures.js.
export const GENRE_COLORS = {
    'Tech House': ['#33498e', '#7b5cd6'],
    'Bass House': ['#7a1f3d', '#e0475b'],
    'Melodic House': ['#0f5e66', '#5fc4b8'],
    'Progressive House': ['#3d2a86', '#3fa0e0'],
    'Deep House': ['#14213d', '#3a6ea5'],
    'Techno': ['#111116', '#4a4a5c'],
    'UK Garage': ['#7a4b12', '#e0a03a'],
    'Trap': ['#2b1a4a', '#a83279'],
    'Hard House': ['#5a0f0f', '#e2512b'],
    'Jersey Club': ['#1f5130', '#6cc36f'],
};

export const EDM_GENRES = [
    'Tech House',
    'Bass House',
    'Melodic House',
    'Progressive House',
    'Deep House',
    'Techno',
    'UK Garage',
    'Hard House',
];

// Each DJ's picture comes from their YouTube channel (saved by the server). To use a licensed
// photo instead, add photo: require('./assets/images/licensed/<file>.jpg') to that DJ.
export const DJ_DATABASE = [

    {
        id: 'Fisher',
        name: 'FISHER',
        youtubeQuery: 'FISHER',
        commonName: true, // must stand alone in titles (see supabase/functions/_shared/setFilters.js)
        youtubeChannelId: 'UCnr1-8gbgQ7YFd8twlBDhhg', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'Vintage Culture',
        name: 'Vintage Culture',
        youtubeQuery: 'Vintage Culture',
        youtubeChannelId: 'UC4N1snt2b0d83vOkvaWP6mg', // official channel (New Sets reads its uploads)
        genres: ['Progressive House', 'Melodic House'],
    },
    {
        id: 'Odd Mob',
        name: 'Odd Mob',
        youtubeQuery: 'Odd Mob',
        youtubeChannelId: 'UCogDK2p-5iY0qpn4lOFLGWA', // official channel (New Sets reads its uploads)
        genres: ['Bass House', 'Tech House'],
    },
    {
        id: 'Disco Lines',
        name: 'Disco Lines',
        youtubeQuery: 'Disco Lines',
        youtubeChannelId: 'UCSVO3zCAiv2Q5GVeGFNVgyQ', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Melodic House'],
    },
    {
        id: 'Riordan',
        name: 'Riordan',
        youtubeQuery: 'Riordan',
        commonName: true, // must stand alone in titles (see supabase/functions/_shared/setFilters.js)
        youtubeChannelId: 'UCgyVv5a-W3ZcBZmSnvwk_ew', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'Mau P',
        name: 'Mau P',
        youtubeQuery: 'Mau P',
        youtubeChannelId: 'UCTJ1YTI-M0LgBl_-JNGCwmw', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'John Summit',
        name: 'John Summit',
        youtubeQuery: 'John Summit',
        youtubeChannelId: 'UCsIVrho83JfwUieSs_UKCmA', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Progressive House'],
    },
    {
        id: 'J. Worra',
        name: 'J. Worra',
        youtubeQuery: 'J. Worra',
        youtubeChannelId: 'UCKbul9QRhCawR1CsEFcKDtA', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Bass House'],
    },
    {
        id: 'Ship Wrek',
        name: 'Ship Wrek',
        youtubeQuery: 'Ship Wrek',
        youtubeChannelId: 'UCMBgTF8d6cZ_y6lnL8NQlcw', // official channel (New Sets reads its uploads)
        genres: ['Bass House'],
    },
    {
        id: 'Gorgon City',
        name: 'Gorgon City',
        youtubeQuery: 'Gorgon City',
        youtubeChannelId: 'UCxD2gCy3e0EUWN5EylcBGMA', // official channel (New Sets reads its uploads)
        genres: ['UK Garage', 'Deep House'],
    },
    {
        id: 'Discloure',
        name: 'Disclosure',
        youtubeQuery: 'Disclosure',
        commonName: true, // must stand alone in titles (see supabase/functions/_shared/setFilters.js)
        youtubeChannelId: 'UCTyZ4LCVRiCEVfkVqdi0m3A', // official channel (New Sets reads its uploads)
        genres: ['UK Garage', 'Deep House'],
    },
    {
        id: 'Discip',
        name: 'Discip',
        youtubeQuery: 'Discip',
        youtubeChannelId: 'UCYWBEn7SchUq923olLWjNug', // official channel (New Sets reads its uploads)
        genres: ['Bass House'],
    },
    {
        id: 'GENESI',
        name: 'GENESI',
        youtubeQuery: 'GENESI',
        youtubeChannelId: 'UCoUWy8Wi8rpa_vzbB1IDbRQ', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'Max Styler',
        name: 'Max Styler',
        youtubeQuery: 'Max Styler',
        youtubeChannelId: 'UC_CrzdzLplnf2lqZwypeM1w', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Bass House'],
    },
    {
        id: 'GUDFELLA',
        name: 'GUDFELLA',
        youtubeQuery: 'GUDFELLA',
        youtubeChannelId: 'UCGFSmOuR7P_TS5XidoF3WkA', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'Layton Giordani',
        name: 'Layton Giordani',
        youtubeQuery: 'Layton Giordani',
        youtubeChannelId: 'UCKZmvCsaDGGGfijZMs9uNjg', // official channel (New Sets reads its uploads)
        genres: ['Techno'],
    },
    {
        id: 'Roddy Lima',
        name: 'Roddy Lima',
        youtubeQuery: 'Roddy Lima',
        youtubeChannelId: 'UClF0lap0s4hMLP2kIeADWtg', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'Green Velvet',
        name: 'Green Velvet',
        youtubeQuery: 'Green Velvet',
        youtubeChannelId: 'UCTQqrOsFi1Rxta5R9mpbX3g', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Techno'],
    },
    {
        id: 'Chris Lorenzo',
        name: 'Chris Lorenzo',
        youtubeQuery: 'Chris Lorenzo',
        youtubeChannelId: 'UCTrorfY74Fs3Nn1za0mUP7g', // official channel (New Sets reads its uploads)
        genres: ['Bass House', 'UK Garage'],
    },
    {
        id: 'Matroda',
        name: 'Matroda',
        youtubeQuery: 'Matroda',
        youtubeChannelId: 'UCwe-ITb2csyXTuB-l2Cf9MA', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Bass House'],
    },
    {
        id: 'SIDEPIECE',
        name: 'SIDEPIECE',
        youtubeQuery: 'SIDEPIECE',
        youtubeChannelId: 'UC4CFtujFMNGXRixR5tCPKdQ', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'Westend',
        name: 'Westend',
        youtubeQuery: 'Westend',
        commonName: true, // must stand alone in titles (see supabase/functions/_shared/setFilters.js)
        youtubeChannelId: 'UCgrA524q825FtGsF3mYyw1g', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: 'OMNOM',
        name: 'OMNOM',
        youtubeQuery: 'OMNOM',
        youtubeChannelId: 'UC_43kOpqmQyDFSk1BYskbuQ', // official channel (New Sets reads its uploads)
        genres: ['Bass House'],
    },
    {
        id: 'AYYBO',
        name: 'AYYBO',
        youtubeQuery: 'AYYBO',
        youtubeChannelId: 'UCpXN2mFZZ76QcwHWeUPEg8g', // official channel (New Sets reads its uploads)
        genres: ['Bass House'],
    },
    {
        id: 'Cloonee',
        name: 'Cloonee',
        youtubeQuery: 'Cloonee',
        youtubeChannelId: 'UC51WF-i8Wtp1PqRc3mXfKaA', // official channel (New Sets reads its uploads)
        genres: ['Tech House'],
    },
    {
        id: "it's murph",
        name: "it's murph",
        youtubeQuery: "it's murph",
        genres: ['Tech House'],
    },
    {
        id: 'MALAA',
        name: 'MALAA',
        youtubeQuery: 'MALAA',
        youtubeChannelId: 'UCIyzc4i5ewvmJLzHFF4G5kw', // official channel (New Sets reads its uploads)
        genres: ['Bass House', 'Tech House'],
    },
    {
        id: 'Fred again..',
        name: 'Fred again..',
        youtubeQuery: 'Fred again..',
        youtubeChannelId: 'UCXF6DMVLIVRr2OQAqyfEGeg', // official channel (New Sets reads its uploads)
        genres: ['UK Garage', 'Melodic House'],
    },
    {
        id: 'Kettama',
        name: 'Kettama',
        youtubeQuery: 'Kettama',
        youtubeChannelId: 'UC8Ux8sqx7e4Z-GQz0QVjPXQ', // official channel (New Sets reads its uploads)
        genres: ['Hard House', 'UK Garage'],
    },
    {
        id: 'Interplanetary Criminal',
        name: 'Interplanetary Criminal',
        youtubeQuery: 'Interplanetary Criminal',
        youtubeChannelId: 'UCCr1ACiFCncsPFXDmGzZPbw', // official channel (New Sets reads its uploads)
        genres: ['UK Garage', 'Hard House'],
    },
    {
        id: 'Silva Bumpa',
        name: 'Silva Bumpa',
        youtubeQuery: 'Silva Bumpa',
        youtubeChannelId: 'UCW_qdUJiD8-VUJMQ7FQ0xRg', // official channel (New Sets reads its uploads)
        genres: ['UK Garage'],
    },
    {
        id: 'TWOFACED',
        name: 'TWOFACED',
        youtubeQuery: 'TWOFACED',
        youtubeChannelId: 'UCnDpU1CO8rU6E6U-Okedg2Q', // official channel (New Sets reads its uploads)
        genres: ['Hard House'],
    },
    {
        // most of their sets are posted by others (Boiler Room, HÖR Berlin, ...), which
        // the search and festival channels pick up; their own channel is @Cloudstechno
        id: 'Clouds',
        name: 'Clouds',
        youtubeQuery: 'Clouds techno', // "Clouds" alone finds mostly sky videos
        commonName: true, // must stand alone in titles (see supabase/functions/_shared/setFilters.js)
        youtubeChannelId: 'UCYzYfEyFVtuMcFOpBO9hysA', // official channel (New Sets reads its uploads)
        genres: ['Hard House', 'Techno'],
    },
    {
        id: 'Ranger Trucco',
        name: 'Ranger Trucco',
        youtubeQuery: 'Ranger Trucco',
        youtubeChannelId: 'UCQCq1yq_83uj9Lrei6yks3g', // official channel (New Sets reads its uploads)
        genres: ['Tech House', 'Deep House', 'Bass House'],
    },
    {
        id: 'Max Dean',
        name: 'Max Dean',
        youtubeQuery: 'Max Dean',
        youtubeChannelId: 'UCaSndVJ-2dYP2wu-G8E2t-w', // official channel (New Sets reads its uploads)
        genres: ['Deep House'],
    },
];
