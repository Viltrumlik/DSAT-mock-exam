import { describe, expect, it } from "vitest";
import { toCsv } from "../csv";

describe("toCsv", () => {
  it("writes a BOM, ';'-separated cells, and quotes what needs quoting", () => {
    const out = toCsv(
      [{ name: 'Ali "Vali"', sum: 35000 }, { name: "a;b", sum: null }],
      [
        { head: "Ism", value: (r) => r.name },
        { head: "Summa", value: (r) => r.sum },
      ],
    );
    expect(out).toBe('﻿Ism;Summa\r\n"Ali ""Vali""";35000\r\n"a;b";\r\n');
  });
});
