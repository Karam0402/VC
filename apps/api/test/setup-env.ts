// Environment for e2e tests: a dedicated database and Redis DB 15, never the dev ones.
const dbUrl =
  process.env.API_TEST_DATABASE_URL ?? "Driver={ODBC Driver 18 for SQL Server};Server=localhost\\SQLEXPRESS;Trusted_Connection=yes;TrustServerCertificate=yes;Database=VelvetCrust_e2e;";
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbUrl;
process.env.REDIS_URL = process.env.API_TEST_REDIS_URL ?? "redis://localhost:6379/15";
process.env.JWT_ACCESS_SECRET = "test-access-secret-0123456789abcdef0123456789";
process.env.OTP_HASH_SECRET = "test-otp-secret-0123456789abcdef0123456789abcd";
process.env.LOG_LEVEL = process.env.TEST_LOG ?? "silent";
process.env.RATE_LIMIT_ENABLED = "false";
process.env.JOBS_ENABLED = "false";
process.env.RAZORPAY_KEY_ID = "rzp_test_e2e000000000";
process.env.RAZORPAY_KEY_SECRET = "test-razorpay-key-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-razorpay-webhook-secret";
process.env.SWAGGER_ENABLED = "true";
process.env.GOOGLE_OAUTH_CLIENT_IDS = "test-client.apps.googleusercontent.com";
