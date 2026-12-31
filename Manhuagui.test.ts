import { expect, test } from "nsh/test";
import { parseManhuaguiDetailHtml } from "./src/sources/manga/manhuagui";

function link(chapterId: number, title: string): string {
  return `<li><a href="/comic/43847/${chapterId}.html" title="${title}">${title}</a></li>`;
}

test("Manhuagui merges paginated chapter blocks into ascending reading order", () => {
  const html = [
    "<h1>测试作品</h1>",
    "<h4><span>单话</span></h4>",
    `<div class="chapter-list cf mt10" id="chapter-list-0"><ul>${link(1005, "第05话")}${link(1004, "第04话")}</ul><ul>${link(1003, "第03话")}</ul></div>`,
    `<div class="chapter-list cf mt10" id="chapter-list-1"><ul>${link(1002, "第02话")}${link(1001, "第01话")}</ul></div>`,
    "<h4><span>单行本</span></h4>",
    `<div class="chapter-list cf mt10" id="chapter-list-2"><ul>${link(2002, "第02卷")}${link(2001, "第01卷")}</ul></div>`,
  ].join("");

  const detail = parseManhuaguiDetailHtml("43847", html);

  expect(detail.chapters!.map((chapter) => chapter.title)).toEqual([
    "第01话",
    "第02话",
    "第03话",
    "第04话",
    "第05话",
    "第01卷",
    "第02卷",
  ]);
  expect(detail.chapters![0].externalId).toBe("/comic/43847/1001.html");
  expect(detail.chapters!.map((chapter) => chapter.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
});

test("Manhuagui removes duplicate chapters while preserving section order", () => {
  const html = [
    "<h1>测试作品</h1>",
    "<h4><span>单话</span></h4>",
    `<div class="chapter-list cf mt10" id="chapter-list-0"><ul>${link(1002, "第02话")}${link(1001, "第01话")}</ul></div>`,
    "<h4><span>番外篇</span></h4>",
    `<div class="chapter-list cf mt10" id="chapter-list-1"><ul>${link(2001, "番外")}</ul></div>`,
    `<div class="chapter-list cf mt10" id="chapter-list-2"><ul>${link(1001, "第01话")}${link(2002, "特别篇")}</ul></div>`,
  ].join("");

  const detail = parseManhuaguiDetailHtml("43847", html);

  expect(detail.chapters!.map((chapter) => chapter.title)).toEqual([
    "第01话",
    "第02话",
    "番外",
    "特别篇",
  ]);
});
