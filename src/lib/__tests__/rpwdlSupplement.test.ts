import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readHospitalProfileRecordFromDisk } from "@/lib/staticDataServer";

/** Wiersze `rpwdl_uzupelnienie.csv`: klucz, dzień stanu rejestru i notka (UWAGI są tylko dla autora pliku). */
const rows = readFileSync("scripts/rpwdl_uzupelnienie.csv", "utf8").trim().split("\n").slice(1).map((line) => {
  const [, key, date, note] = /^([^,]+),([^,]*),"([^"]*)",/.exec(line)!;
  return { key, date, note };
});

describe("poprawki rejestru RPWDL (rpwdl_uzupelnienie.csv)", () => {
  it("każdy wiersz jest w profilach szpitali: po zmianie pliku trzeba uruchomić build_rpwdl_profiles.py i build_rpwdl_summary_profiles.py", async () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const { key, date, note } of rows) {
      const profile = await readHospitalProfileRecordFromDisk(key);
      expect(profile, key).toBeTruthy();
      expect(profile!.register_date ?? "", key).toBe(date);
      expect(profile!.register_note ?? "", key).toBe(note);
    }
  });
});
