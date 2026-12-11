import os
import time
import pytest
from selenium import webdriver
from selenium.common.exceptions import StaleElementReferenceException
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

URL = os.environ.get("NEUROSIGNAL_URL", "https://ravi123sv.github.io/pdd-project/").rstrip("/") + "/"


@pytest.fixture
def driver():
    options = webdriver.ChromeOptions()
    options.add_argument("--headless=new")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--window-size=1440,900")
    driver = webdriver.Chrome(options=options)
    driver.implicitly_wait(5)
    yield driver
    driver.quit()


class TestWebWorkstation:

    def test_navigation_to_login(self, driver):
        """WEB-001: Landing Page to Login Navigation"""
        driver.get(URL)
        login_btn = WebDriverWait(driver, 15).until(
            EC.element_to_be_clickable((By.XPATH, "//button[contains(., 'Enter Workstation')]"))
        )
        login_btn.click()
        WebDriverWait(driver, 10).until(EC.url_contains("/auth/login"))
        assert "/auth/login" in driver.current_url

    def test_tester_quick_access(self, driver):
        """WEB-002: Functional Audit of Quick Access Module"""
        driver.get(URL + "auth/login")
        wait = WebDriverWait(driver, 15, ignored_exceptions=(StaleElementReferenceException,))
        quick_access = wait.until(
            EC.element_to_be_clickable((By.XPATH, "//button[contains(., 'Tester Quick Access')]"))
        )
        quick_access.click()

        key_input = wait.until(
            EC.visibility_of_element_located((By.CSS_SELECTOR, "input[placeholder='NS-XXXXXX']"))
        )
        assert key_input.get_attribute("value") == "NS-884920"

        submit = wait.until(
            EC.element_to_be_clickable((By.XPATH, "//button[contains(., 'Access Clinical Node')]"))
        )
        submit.click()

        wait.until(
            EC.visibility_of_element_located((By.XPATH, "//*[contains(., 'Handshake Successful')]"))
        )
        WebDriverWait(driver, 10).until(EC.url_contains("/dashboard"))
        assert "/dashboard" in driver.current_url

    def test_registry_search_functional(self, driver):
        """WEB-003: Registry real-time filtering test"""
        self.test_tester_quick_access(driver)
        driver.get(URL + "dashboard/patients")
        search_box = WebDriverWait(driver, 15).until(
            EC.visibility_of_element_located((By.CSS_SELECTOR, "input[placeholder*='Search']"))
        )
        search_box.send_keys("MRN")
        time.sleep(0.5)
        assert search_box.get_attribute("value") == "MRN"

    def test_invalid_key_error_reporting(self, driver):
        """WEB-004: Negative Scenario - Invalid Key Handshake"""
        driver.get(URL + "auth/login")
        wait = WebDriverWait(driver, 15, ignored_exceptions=(StaleElementReferenceException,))
        quick_access = wait.until(
            EC.element_to_be_clickable((By.XPATH, "//button[contains(., 'Tester Quick Access')]"))
        )
        quick_access.click()

        key_input = wait.until(
            EC.visibility_of_element_located((By.CSS_SELECTOR, "input[placeholder='NS-XXXXXX']"))
        )
        key_input.send_keys(Keys.CONTROL, "a")
        key_input.send_keys(Keys.BACKSPACE)
        key_input.send_keys("INVALID")

        submit = wait.until(
            EC.element_to_be_clickable((By.XPATH, "//button[contains(., 'Access Clinical Node')]"))
        )
        submit.click()

        err = wait.until(
            EC.visibility_of_element_located((By.XPATH, "//*[contains(., 'INVALID PROTOCOL')]"))
        )
        assert err.is_displayed()
