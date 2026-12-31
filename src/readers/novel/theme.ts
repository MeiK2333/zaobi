import type { NovelTheme } from "../../core/types";

export interface NovelThemeClasses {
  surface: string;
  text: string;
  muted: string;
}

export function novelThemeClasses(theme: NovelTheme): NovelThemeClasses {
  switch (theme) {
    case "paper":
      return {
        surface: "bg-reader-paper",
        text: "text-reader-paper-foreground",
        muted: "text-reader-paper-muted",
      };
    case "sepia":
      return {
        surface: "bg-reader-sepia",
        text: "text-reader-sepia-foreground",
        muted: "text-reader-sepia-muted",
      };
    case "green":
      return {
        surface: "bg-reader-green",
        text: "text-reader-green-foreground",
        muted: "text-reader-green-muted",
      };
    case "night":
      return {
        surface: "bg-reader-night",
        text: "text-reader-night-foreground",
        muted: "text-reader-night-muted",
      };
    default:
      return {
        surface: "bg-background",
        text: "text-foreground",
        muted: "text-muted-foreground",
      };
  }
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

/** Add two full-width spaces for CJK paragraph indentation unless already indented. */
export function formatNovelParagraph(text: string, firstLineIndent: boolean): string {
  if (!firstLineIndent || !text) return text;
  if (/^[\s\u3000]/.test(text) || !CJK_RE.test(text)) return text;
  return `\u3000\u3000${text}`;
}
