export const nhentaiSearchFixture = {
  result: [
    {
      id: 42,
      media_id: "100",
      english_title: "Example Gallery",
      japanese_title: "サンプル",
      thumbnail: "galleries/100/thumb.webp",
      thumbnail_width: 250,
      thumbnail_height: 350,
      num_pages: 20,
      num_favorites: 5,
    },
    {
      id: 43,
      media_id: "101",
      english_title: null,
      japanese_title: "日本語のみ",
      thumbnail: "galleries/101/thumb.jpg",
      num_pages: 8,
      num_favorites: 1,
    },
  ],
  num_pages: 3,
  per_page: 25,
  total: 60,
};

export const nhentaiGalleryFixture = {
  id: 42,
  media_id: "100",
  title: {
    english: "Example Gallery",
    japanese: "サンプル",
    pretty: "Example",
  },
  cover: { path: "galleries/100/cover.webp", width: 350, height: 500 },
  thumbnail: { path: "galleries/100/thumb.webp", width: 250, height: 350 },
  scanlator: "Example Scans",
  upload_date: 1700000000,
  tags: [
    { id: 1, type: "tag", name: "example", slug: "example" },
    { id: 2, type: "artist", name: "Artist Name", slug: "artist-name" },
    { id: 3, type: "language", name: "english", slug: "english" },
    { id: 4, type: "artist", name: "Second Artist", slug: "second-artist" },
    { id: 5, type: "tag", name: "example", slug: "example" },
  ],
  num_pages: 20,
  num_favorites: 5,
  pages: [
    { path: "galleries/100/1.jpg", width: 1280, height: 1800 },
    { path: "galleries/100/2.png", width: 1280, height: 1800 },
    { path: "", width: 0, height: 0 },
  ],
};
