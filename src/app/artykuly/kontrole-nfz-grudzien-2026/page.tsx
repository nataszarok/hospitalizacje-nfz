import type { Metadata } from "next";
import { ControlUpdateArticle } from "@/components/articles/ControlUpdateArticle";
import { CONTROL_GROUPS, CONTROL_TEXTS, CONTROL_UPDATE_FILE } from "@/components/articles/controlUpdateText";
import { findArticle } from "@/lib/articles";
import { articleMetadata } from "@/lib/articlePreview";
import { buildControlUpdate } from "@/lib/controlUpdate";
import { readControlUpdateFileFromDisk } from "@/lib/controlUpdateServer";

const article = findArticle("kontrole-nfz-grudzien-2026");

export const metadata: Metadata = articleMetadata(article.slug);

export default async function ControlUpdateRoute() {
  const data = buildControlUpdate(await readControlUpdateFileFromDisk(CONTROL_UPDATE_FILE), CONTROL_GROUPS, CONTROL_TEXTS);
  return <ControlUpdateArticle data={data} title={article.title} kicker={article.kicker} />;
}
