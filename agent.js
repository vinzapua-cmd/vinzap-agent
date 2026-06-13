const express = require('express');
const { chromium } = require('playwright');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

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
      extraHTTPHeaders: {
        'Accept-Language': 'uk-UA,uk;q=0.9',
      }
    });

    const page = await context.newPage();

    // Заходимо на exist.ua
    console.log('Відкриваємо exist.ua...');
    await page.goto('https://exist.ua/uk/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500 + Math.random() * 1500);

    // Вводимо VIN в пошук
    console.log('Шукаємо VIN:', vin);
    const searchInput = await page.$('[name="search"], input[type="search"], .header-search__input');

    if (searchInput) {
      await searchInput.click();
      await page.waitForTimeout(300 + Math.random() * 300);
      await searchInput.fill('');
      await searchInput.type(vin, { delay: 80 + Math.random() * 50 });
      await page.waitForTimeout(800);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(3000);

      // Отримуємо інфо про авто
      const carInfo = await page.evaluate(() => {
        const vinBlock = document.querySelector('.vin-info, .car-info, [class*="vin"], [class*="car-info"]');
        return vinBlock ? vinBlock.innerText : null;
      });

      results.car_info = carInfo;
      results.url = page.url();
    }

    // Шукаємо кожну запчастину
    for (const part of partsList) {
      await page.waitForTimeout(1000 + Math.random() * 1000);

      try {
        await searchInput.fill('');
        await searchInput.type(part, { delay: 80 });
        await page.waitForTimeout(800);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(2500);

        const partResults = await page.evaluate(() => {
          const items = [];
          document.querySelectorAll('.product-item, .search-result-item, [class*="product"]').forEach((el, i) => {
            if (i < 5) {
              items.push({
                name: el.querySelector('[class*="name"], h3, h2')?.innerText?.trim(),
                price: el.querySelector('[class*="price"]')?.innerText?.trim(),
                brand: el.querySelector('[class*="brand"]')?.innerText?.trim(),
              });
            }
          });
          return items;
        });

        results.parts.push({ part, results: partResults });
      } catch(e) {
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

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'vinzap-agent', time: new Date() });
});

// Пошук запчастин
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
