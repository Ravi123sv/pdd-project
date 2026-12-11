const { Builder, By, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');

// NeuroSignal Web Workstation E2E Automation Suite
const BASE_URL = (process.env.NEUROSIGNAL_URL || 'https://ravi123sv.github.io/pdd-project/').replace(/\/+$/, '') + '/';

async function runLoginAudit() {
  const options = new chrome.Options().addArguments('--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900');
  let driver = await new Builder()
    .forBrowser('chrome')
    .setChromeOptions(options)
    .build();

  try {
    console.log(`🚀 Initializing NeuroSignal Web Functional Audit (${BASE_URL})...`);

    // 1. Landing Page Handshake (wait past 2.5s splash screen)
    await driver.get(BASE_URL);
    await driver.wait(until.titleContains('NeuroSignal'), 15000);
    const enterBtn = await driver.wait(
      until.elementLocated(By.xpath("//button[contains(., 'Enter Workstation')]")),
      15000
    );
    await driver.wait(until.elementIsVisible(enterBtn), 10000);
    console.log("✅ Landing Page Verified.");

    // 2. Gateway Navigation
    await enterBtn.click();
    await driver.wait(until.urlContains('/auth/login'), 10000);
    console.log("✅ Authentication Gateway Active.");

    // 3. Tester Quick Access Module (Master Key NS-884920)
    const quickAccess = await driver.wait(
      until.elementLocated(By.xpath("//button[contains(., 'Tester Quick Access')]")),
      10000
    );
    await driver.wait(until.elementIsVisible(quickAccess), 10000);
    await quickAccess.click();

    const submitBtn = await driver.wait(
      until.elementLocated(By.xpath("//button[contains(., 'Access Clinical Node')]")),
      10000
    );
    await driver.wait(until.elementIsVisible(submitBtn), 10000);
    await submitBtn.click();

    // 4. Dashboard Presence Check
    await driver.wait(until.urlContains('/dashboard'), 20000);
    console.log("✅ Global Dashboard Handshake Successful.");

    // 5. Patient Registry Verification
    await driver.get(BASE_URL + 'dashboard/patients');
    await driver.wait(until.elementLocated(By.css('input')), 15000);
    console.log("✅ Clinical Registry Load Verified.");
  } catch (err) {
    console.error("❌ Selenium Audit Failed:", err);
    process.exitCode = 1;
  } finally {
    await driver.quit();
    console.log("🏁 Web Functional Audit Concluded.");
  }
}

runLoginAudit();
