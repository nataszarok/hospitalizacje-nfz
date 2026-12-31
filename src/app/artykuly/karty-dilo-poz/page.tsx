import type { Metadata } from "next";
import { DiloArticle } from "@/components/articles/DiloArticle";
import { findArticle } from "@/lib/articles";
import { articleMetadata } from "@/lib/articlePreview";
import { decodeDilo } from "@/lib/diloArticle";
import { readDiloFileFromDisk } from "@/lib/diloArticleServer";

const article = findArticle("karty-dilo-poz");

export const metadata: Metadata = articleMetadata(article.slug);

export default async function DiloRoute() {
  const file = await readDiloFileFromDisk();
  return <DiloArticle providers={decodeDilo(file)} year={file.year} title={article.title} kicker={article.kicker} />;
}
