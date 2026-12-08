-- Separate databases for integration tests (both are wiped on every test run).
CREATE DATABASE food_bakery_erp_test OWNER erp;
CREATE DATABASE food_bakery_erp_api_test OWNER erp;
