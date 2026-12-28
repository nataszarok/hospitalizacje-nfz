import { buildHospitalCodes } from "@/lib/hospitalCodes";
import { HOSPITAL_PAGE_KEYS, hospitalPageKey, hospitalSlug } from "@/lib/hospitalPages";
import { readHospitalPaymentFromDisk } from "@/lib/staticDataServer";

// Wszystkie grupy JGP szpitala z kwotami: plik `/szpitale/<NIP>-<OW>/kody.json`, budowany raz podczas statycznego eksportu.
// Osobny plik, bo pełna lista (do ok. 70 KB po kompresji) jest potrzebna dopiero po otwarciu okna z kodami.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return HOSPITAL_PAGE_KEYS.map((key) => ({ id: hospitalSlug(key) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const key = hospitalPageKey((await params).id);
  if (!key) return new Response(null, { status: 404 });
  return Response.json(buildHospitalCodes(await readHospitalPaymentFromDisk(key)));
}
