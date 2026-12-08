# TrueCalc

TrueCalc is an independently created website with free calculators for everyday math, money, health, and unit conversions.

Use the site at [truecalc.vercel.app](https://truecalc.vercel.app/).

AI crawlers can use [robots.txt](https://truecalc.vercel.app/robots.txt) and the [LLM site guide](https://truecalc.vercel.app/llms.txt), with expanded factual notes in [llms-full.txt](https://truecalc.vercel.app/llms-full.txt).

## Calculators

- Basic and scientific calculator
- Percentage and fraction calculators
- Loan payment and compound growth calculators
- BMI calculator
- Unit converter for length, weight, area, volume, temperature, speed, data, and energy

Calculator results are estimates based on the inputs and assumptions shown. Health, finance, and other results are for general information, not professional advice.

## Run locally

The site is static and does not need a build step. From the project folder, start a local static server, for example:

```powershell
python -m http.server 8000
```

Then open `http://localhost:8000` in a browser. The calculators work locally; visitor counts may only be available on the configured production site.

## Run tests

Install Node.js, then run:

```powershell
npm test
```

## Privacy

Calculations run in the browser. The visitor counter sends random browser and session identifiers to estimate visitor totals; calculator inputs and results are not sent. A browser can be counted again if its stored identifier is cleared or a different browser or device is used. The analytics service provider may process standard connection metadata when handling requests.

## License

This project is released under the MIT License. See [LICENSE](./LICENSE).
# chakra-cycle-works
