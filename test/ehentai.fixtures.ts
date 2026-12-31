export const ehentaiGdataFixture = {
  gmetadata: [
    {
      gid: 4286553,
      token: "7752f150d6",
      title: "Example Gallery",
      title_jpn: "サンプル",
      category: "Doujinshi",
      thumb: "https://ehgt.org/w/1/cover.webp",
      uploader: "uploader",
      posted: "1793153501",
      filecount: "45",
      filesize: 599167632,
      rating: "4.23",
      torrentcount: "1",
      tags: ["language:english", "language:translated", "artist:tooop"],
      expunged: false,
    },
  ],
};

export const ehentaiSearchHtml = `
<table class="itg gltc"><tr><th>Published</th><th>Title</th></tr>
<tr>
  <td class="gl1c glcat"><div class="cn ct2">Doujinshi</div></td>
  <td class="gl2c"><div class="glthumb"><div><img src="data:image/gif;base64,AAAA" data-src="https://ehgt.org/w/1/thumb.webp" alt="Example &amp; Gallery" /></div></div></td>
  <td class="gl3c glname">
    <a href="https://e-hentai.org/g/4286553/7752f150d6/">
      <div class="glink">Example &amp; Gallery</div>
      <div class="gt" title="language:english"></div>
      <div class="gt" title="language:translated"></div>
      <div class="gt" title="artist:tooop"></div>
    </a>
  </td>
  <td class="gl4c glhide"><div>266 pages</div></td>
</tr>
<tr>
  <td class="gl1c glcat"><div class="cn ct1">Misc</div></td>
  <td class="gl2c"><div class="glthumb"><div><img data-src="https://ehgt.org/w/2/thumb2.webp" src="https://ehgt.org/w/2/fallback.webp" /></div></div></td>
  <td class="gl3c glname">
    <a href="https://e-hentai.org/g/4286554/aaaaaaaaaa/">
      <div class="glink">Second Gallery</div>
      <div class="gt" title="parody:work"></div>
    </a>
  </td>
  <td class="gl4c glhide"><div>24 pages</div></td>
</tr>
<tr><td>Not a gallery</td><td><a href="https://e-hentai.org/g/1/bbbbbbbbbb/">x</a></td></tr>
</table>
<div class="searchnav"><a id="unext" href="https://e-hentai.org/?next=1">Older</a></div>
<div class="searchnav"><a id="dnext" href="https://e-hentai.org/?f_search=x&amp;next=42">Next</a></div>
`;

export const ehentaiFrontHtml = `
<table class="itg gltc"><tr><th>Published</th><th>Title</th></tr>
<tr>
  <td class="gl1c glcat"><div class="cn ct1">Misc</div></td>
  <td class="gl2c"><div class="glthumb"><div><img src="https://ehgt.org/w/3/thumb3.webp" /></div></div></td>
  <td class="gl3c glname">
    <a href="https://e-hentai.org/g/4445443/d0dea639e9/">
      <div class="glink">Front Page Gallery</div>
      <div class="gt" title="language:chinese"></div>
    </a>
  </td>
  <td class="gl4c glhide"><div>15 pages</div></td>
</tr>
</table>
<div class="searchnav"><a id="unext" href="https://e-hentai.org/?next=4445443">Older</a></div>
`;

export const ehentaiGalleryPageHtml = (links: string): string => `
<div id="gdt" class="gt200">${links}</div>
`;

export const ehentaiGalleryHtml = ehentaiGalleryPageHtml(`
  <a href="https://e-hentai.org/s/aaaa/4286553-2"><div title="Page 2"></div></a>
  <a href="https://e-hentai.org/s/bbbb/4286553-1"><div title="Page 1"></div></a>
  <a href="https://e-hentai.org/s/cccc/9999-1"><div title="Other gallery"></div></a>
`);
