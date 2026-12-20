# Receptai

Šeimos tortų receptų knyga – paprasta svetainė, kuri receptus skaito iš Google Sheets lentelės.

- Visi tortai vienoje A–Ž eilėje, paieška (pavadinimas, produktas), filtrai pagal žymas ir ★ mėgstamus. Kortelėse – sudėtingumas ir bendras laikas.
- Atidarius tortą matomas visas receptas, skirtukais galima pereiti prie atskiros dalies, „Mano pastabų“ ir „Kepimo žurnalo“.
- **Kiekis**: ½, ×1, ×1½, ×2, ×3, bet koks kitas daugiklis arba norimas svoris (kg). Perskaičiuojami ir tekste pažymėti kiekiai (`{120 g}`).
- **Laikmačiai**: žingsniuose paspaudus „⏱ 30 min“ paleidžiamas laikmatis su garsu.
- **Kada pradėti?** – nurodžius, kada tortas turi būti paruoštas, sudaromas planas pagal lapo „Planas“ etapus.
- **Pirkinių sąrašas**: susumuoti produktai, sugrupuoti pagal parduotuvės skyrius, su pakuočių skaičiumi; „jau turiu“ žymės; dalių pasirinkimas; išsaugoti kaip paveikslėlį arba pasidalinti. **Bendras sąrašas** keliems tortams.
- **Šokolado skaičiuoklė**, **gaminimas žingsnis po žingsnio**, pasirenkamas **„Ekranas neužges“**.
- Veikia ir **be interneto** (programa ir nuotraukos išsaugomos įrenginyje).

## Kaip prijungti lentelę

Lentelės nuoroda nėra saugoma šiame kode – ji įrašoma tik jūsų naršyklėje.
Pirmą kartą atidarykite svetainę su `?s=` ir lentelės ID, pvz.:

```
https://smogikas.github.io/receptai/?s=LENTELĖS_ID
```

arba įklijuokite nuorodą puslapyje ⚙ Nustatymai. Lentelė turi būti bendrinama „Bet kas, turintis nuorodą – žiūrėtojas“.

## Lentelės struktūra

| Lapas | Stulpeliai |
|---|---|
| `Receptai` | `id`, `pavadinimas`, `dydis`, `skersmuo_cm`, `aprasymas`, `saltinis`, `nuotrauka`, `nuotrauka_pjuvis`, `svoris_kg`, `sudetingumas`, `zymos`, `megstamas`, `tipas` (`Tortai` / `Sūrio pyragai` / `Keksiukai ir pyragaičiai` / `Glazūros`; tuščia = Tortai), `skyrius` (`Saldumynai` / `Šalti patiekalai`; tuščia = Saldumynai) |
| `Planas` | `recepto_id`, `etapas`, `darbas_min`, `laukti_min`, `laukimas` |
| `Prekės` | `preke`, `skyrius`, `pakuote_kiekis`, `pakuote_vienetas`, `pakuote_pavadinimas` |
| `Mano pastabos` | `recepto_id`, `data`, `tekstas`, `id` (pildoma iš svetainės) |
| `Kepimo žurnalas` | `recepto_id`, `data`, `proga`, `pastaba`, `nuotraukos`, `id` (pildoma iš svetainės) |
| `Ingredientai` | `recepto_id`, `dalis`, `kiekis`, `kiekis_iki`, `vienetas`, `ingredientas`, `preke`, `pastaba` |
| `Gaminimas` | `recepto_id`, `dalis`, `tipas` (`žingsnis` / `pastaba`), `tekstas` |

Dalis, kurios pavadinime yra „(2 … variantas)“ arba „nebūtina“, pirkinių sąraše iš pradžių būna išjungta.
`nuotrauka_pjuvis` – torto pjūvis su sluoksniais (pagrindinė nuotrauka: rodoma sąraše ir pirma recepte), `nuotrauka` – viso torto vaizdas; recepte nuotraukos keičiasi automatiškai, pjūvis užpildo rėmelį (centruotas), viso torto nuotrauka niekada neapkarpoma – jei netelpa, rodoma visa ant išblukinto fono. Tinka bet kokia https nuoroda arba Google Drive failo nuoroda (failas turi būti bendrinamas), galima kelios nuorodos, atskirtos tarpu.

Svetainė – keli statiniai failai (`index.html`, `style.css`, `app.js`), be jokių priklausomybių.

## Išsaugojimo paslauga (pastabos, žurnalas, mėgstami)

Svetainė lentelę tik skaito. Kad iš svetainės būtų galima rašyti pastabas, pildyti kepimo žurnalą su nuotraukomis ir žymėti mėgstamus, prie lentelės prijungiama nemokama Google Apps Script paslauga (failas `apps-script/Kodas.gs`). Nuotraukos keliamos į Google Drive aplanko „Receptai nuotraukos“ poaplankį „Kepimo žurnalas“.

1. Atidarykite lentelę → **Plėtiniai → Apps Script**.
2. Ištrinkite visą tekstą, įklijuokite `apps-script/Kodas.gs` turinį, išsaugokite.
3. **Įdiegti → Naujas įdiegimas** → tipas **Žiniatinklio programa**; *Vykdyti kaip*: **Aš**, *Kas turi prieigą*: **Bet kas** → **Įdiegti** → leiskite prieigą savo Google paskyrai.
4. Nukopijuotą nuorodą (`https://script.google.com/macros/s/…/exec`) įklijuokite svetainėje **⚙ Nustatymai → Išsaugojimo paslauga**.

Nuoroda veikia kaip slaptažodis – ji saugoma tik naršyklėje, ne šiame kode. ⚙ Nustatymuose rodoma „Nuoroda kitam įrenginiui“ prijungia ir lentelę, ir išsaugojimą vienu paspaudimu.
