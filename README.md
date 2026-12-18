# Receptai

Šeimos tortų receptų knyga – paprasta svetainė, kuri receptus skaito iš Google Sheets lentelės.

- Visi tortai vienoje A–Ž eilėje, su paieška (pagal pavadinimą ar produktą).
- Atidarius tortą matomas visas receptas, o skirtukais galima pereiti prie atskiros dalies (biskvitas, sirupas, kremas…).
- **Kiekis**: ½, ×1, ×1½, ×2, ×3 arba bet koks kitas daugiklis – perskaičiuojami visi ingredientai.
- **Pirkinių sąrašas**: susumuoja visus produktus, galima pažymėti, ką jau turite, išjungti nereikalingas dalis, išsaugoti kaip paveikslėlį arba pasidalinti.
- **Gaminimas žingsnis po žingsnio**: didelis tekstas, vienas žingsnis ekrane.
- **Ekranas neužges** – pasirenkamas jungiklis (įjungiamas tik paspaudus).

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
| `Receptai` | `id`, `pavadinimas`, `dydis`, `skersmuo_cm`, `aprasymas`, `saltinis`, `nuotrauka`, `nuotrauka_pjuvis` |
| `Ingredientai` | `recepto_id`, `dalis`, `kiekis`, `kiekis_iki`, `vienetas`, `ingredientas`, `preke`, `pastaba` |
| `Gaminimas` | `recepto_id`, `dalis`, `tipas` (`žingsnis` / `pastaba`), `tekstas` |

Dalis, kurios pavadinime yra „(2 … variantas)“ arba „nebūtina“, pirkinių sąraše iš pradžių būna išjungta.
`nuotrauka_pjuvis` – torto pjūvis su sluoksniais (pagrindinė nuotrauka: rodoma sąraše ir pirma recepte), `nuotrauka` – viso torto vaizdas; recepte nuotraukos keičiasi automatiškai, pjūvis užpildo rėmelį (centruotas), viso torto nuotrauka niekada neapkarpoma – jei netelpa, rodoma visa ant išblukinto fono. Tinka bet kokia https nuoroda arba Google Drive failo nuoroda (failas turi būti bendrinamas), galima kelios nuorodos, atskirtos tarpu.

Svetainė – keli statiniai failai (`index.html`, `style.css`, `app.js`), be jokių priklausomybių.
