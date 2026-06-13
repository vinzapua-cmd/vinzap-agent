const express = require('express');
const { chromium } = require('playwright');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 8080;

async function searchOnExist(vin, partsList) {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
    ]
  });

  const results = { vin, car_info: null, parts: [] };

  try {
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      locale: 'uk-UA',
      viewport: { width: 1280, height: 800 },
    });

    const page = await context.newPage();

    // Заходимо напряму по VIN
    console.log('Шукаємо VIN на exist.ua...');
    await page.goto(`https://exist.ua/uk/search/?search=${encodeURIComponent(vin)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    await page.waitForTimeout(3000);

    // Зберігаємо скріншот для дебагу
    await page.screenshot({ path: '/tmp/exist_vin.png' });

    // Отримуємо весь текст сторінки
    const bodyText = await page.evaluate(() => document.body.innerText);
    const url = page.url();
    console.log('URL після пошуку:', url);
    console.log('Текст сторінки (перші 500 символів):', bodyText.substring(0, 500));

    // Шукаємо інфо про авто в тексті
    if (bodyText.includes('Kia') || bodyText.includes('Hyundai') || bodyText.includes('Toyota')) {
      results.car_info = bodyText.substring(0, 300);
    }

    results.url = url;
    results.page_text_preview = bodyText.substring(0, 500);

    // Тепер шукаємо запчастини
    for (const part of partsList) {
      await page.waitForTimeout(1500 + Math.random() * 1000);

      try {
        console.log('Шукаємо запчастину:', part);
        await page.goto(`https://exist.ua/uk/search/?search=${encodeURIComponent(part)}&car_vin=${encodeURIComponent(vin)}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000
        });
        await page.waitForTimeout(2500);

        const partText = await page.evaluate(() => document.body.innerText);
        const partUrl = page.url();

        // Парсимо результати
        const partResults = await page.evaluate(() => {
          const items = [];
          // Спробуємо різні селектори
          const selectors = [
            '.product-item',
            '.catalog-item',
            '.search-result',
            '[class*="product"]',
            '[class*="item"]',
            'article',
          ];

          for (const sel of selectors) {
            const els = document.querySelectorAll(sel);
            if (els.length > 0) {
              els.forEach((el, i) => {
                if (i < 5) {
                  const name = el.querySelector('h2, h3, [class*="name"], [class*="title"]')?.innerText?.trim();
                  const price = el.querySelector('[class*="price"]')?.innerText?.trim();
                  const brand = el.querySelector('[class*="brand"]')?.innerText?.trim();
                  if (name) items.push({ name, price, brand });
                }
              });
              if (items.length > 0) break;
            }
          }
          return items;
        });

        results.parts.push({
          part,
          url: partUrl,
          results: partResults,
          text_preview: partText.substring(0, 300)
        });

      } catch(e) {
        console.error('Помилка пошуку запчастини:', e.message);
        results.parts.push({ part, error: e.message });
      }
    }

  } catch (e) {
    console.error('Помилка агента:', e.message);
    results.error = e.message;
  } finally {
    await browser.close();
  }

  return results;
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'vinzap-agent', time: new Date() });
});

app.post('/search', async (req, res) => {
  const { vin, parts } = req.body;
  if (!vin) return res.status(400).json({ error: 'VIN обовязковий' });

  try {
    console.log(`Запит: VIN=${vin}, parts=${JSON.stringify(parts)}`);
    const result = await searchOnExist(vin, parts || []);
    res.json({ success: true, data: result });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`VinZap агент запущено на порту ${PORT}`);
});
