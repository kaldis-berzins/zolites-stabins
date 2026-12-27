# Zolītes stabiņš

Zolītes punktu skaitītājs četriem. Visi, kas atver lapu, redz un raksta tās pašas spēles. Claude konts nav vajadzīgs.

## Kas jānorāda docker compose failā

| Kas | Vērtība |
|---|---|
| Build konteksts | šī mape |
| Ports konteinerā | `3000` |
| Datu sējums | `/data` (bez tā spēles pazūd, kad konteineru izveido no jauna) |
| `PASSWORD` | Nav obligāts. Ja iestatīts, pārlūks prasīs paroli; lietotājvārds var būt jebkāds |
| `PORT` | Nav obligāts, noklusējums `3000` |

Ja `/data` piesaisti mapei serverī, nevis nosauktam sējumam, tai jābūt rakstāmai lietotājam ar UID 1000:

    sudo chown 1000:1000 ./data

Laiks spēļu nosaukumos nāk no telefona, tāpēc konteineram laika josla nav jāiestata.

## Drošība

Bez `PASSWORD` ikviens, kas var atvērt lapu, var arī mainīt punktus. Ja lapa ir pieejama no interneta, iestati paroli un liec priekšā HTTPS (piemēram, Caddy, Traefik vai nginx), jo bez HTTPS parole ceļo nešifrēta.

## Dati

Katra spēle ir viens JSON fails mapē `/data`. Rezerves kopijai pietiek nokopēt šo mapi. Palaid tikai vienu konteinera eksemplāru uz vienu datu mapi.

## Bez Docker

    DATA_DIR=./data npm start

Vajag Node 22 vai jaunāku. Atkarību nav, tāpēc `npm install` nav jāpalaiž. Izstrādei: `npm run dev`.
