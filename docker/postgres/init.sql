-- Runs once on first start of the Postgres volume (docker-entrypoint-initdb.d).
-- `incident`: development database. `incident_test`: reset by API integration tests.
CREATE DATABASE incident;
CREATE DATABASE incident_test;
