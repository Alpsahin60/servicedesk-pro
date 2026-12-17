import { describe, it, expect, vi, afterEach } from "vitest";
import { base32Decode, base32Encode, decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, hashRecoveryCode, hotp, otpauthUri, stepOf, verifyTotp } from "@/lib/totp";

afterEach(() => vi.unstubAllEnvs());

// Testvektoren aus RFC 6238, Anhang B (SHA-1, Geheimnis "12345678901234567890").
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP nach RFC 6238", () => {
  it("liefert die offiziellen Testvektoren (8-stellig, daraus die letzten 6 Stellen)", () => {
    const vectors: [number, string][] = [
      [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
      [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
    ];
    for (const [seconds, eight] of vectors) {
      expect(hotp(RFC_SECRET, stepOf(seconds * 1000), 8)).toBe(eight);
      expect(hotp(RFC_SECRET, stepOf(seconds * 1000))).toBe(eight.slice(2));
    }
  });

  it("kodiert und dekodiert base32 verlustfrei", () => {
    for (let i = 0; i < 20; i++) {
      const s = generateSecret();
      expect(base32Encode(base32Decode(s))).toBe(s);
      expect(s).toMatch(/^[A-Z2-7]{32}$/);
    }
    expect(() => base32Decode("0189")).toThrow();
  });

  it("akzeptiert Code im Fenster ±1, lehnt weiter entfernte, falsche und missgebildete ab", () => {
    const t = 1_700_000_000_000;
    const ok = hotp(RFC_SECRET, stepOf(t));
    expect(verifyTotp(RFC_SECRET, ok, t)).toBe(stepOf(t));
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, stepOf(t) - 1), t)).toBe(stepOf(t) - 1);
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, stepOf(t) + 1), t)).toBe(stepOf(t) + 1);
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, stepOf(t) + 3), t)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "000000", t) === null || hotp(RFC_SECRET, stepOf(t)) === "000000").toBe(true);
    for (const bad of ["", "12345", "1234567", "abcdef", "12 345"]) expect(verifyTotp(RFC_SECRET, bad, t)).toBeNull();
  });

  it("baut einen otpauth-Link mit sauber kodierten Teilen", () => {
    const uri = otpauthUri("ABC234", "a+b@example.test");
    expect(uri).toMatch(/^otpauth:\/\/totp\/ServiceDesk%20Pro%3Aa%2Bb%40example\.test\?secret=ABC234&issuer=ServiceDesk%20Pro/);
  });
});

describe("Geheimnis verschlüsselt speichern", () => {
  it("verschlüsselt mit AES-GCM, entschlüsselt wieder und erkennt Manipulation", () => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-key-material-for-unit-tests");
    const secret = generateSecret();
    const stored = encryptSecret(secret);
    expect(stored).not.toContain(secret);
    expect(stored.startsWith("v1:")).toBe(true);
    expect(encryptSecret(secret)).not.toBe(stored); // frischer Zufallswert pro Verschlüsselung
    expect(decryptSecret(stored)).toBe(secret);
    const tampered = stored.slice(0, -2) + (stored.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("entschlüsselt nicht mit einem anderen Schlüssel und verlangt NEXTAUTH_SECRET", () => {
    vi.stubEnv("NEXTAUTH_SECRET", "schluessel-eins-fuer-den-test");
    const stored = encryptSecret("GEHEIM234");
    vi.stubEnv("NEXTAUTH_SECRET", "schluessel-zwei-fuer-den-test");
    expect(() => decryptSecret(stored)).toThrow();
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(() => encryptSecret("x")).toThrow(/NEXTAUTH_SECRET/);
  });
});

describe("Wiederherstellungscodes", () => {
  it("sind einzigartig, gut lesbar und werden unabhängig von der Schreibweise gleich gehasht", () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    const c = codes[0];
    expect(hashRecoveryCode(c)).toBe(hashRecoveryCode(c.toLowerCase().replace("-", " ")));
    expect(hashRecoveryCode(c)).not.toContain(c.replace("-", ""));
    expect(hashRecoveryCode(codes[1])).not.toBe(hashRecoveryCode(c));
  });
});
