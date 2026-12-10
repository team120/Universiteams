# The alert channels' variables refuse what can't reach a Telegram group or a mailbox, so a
# wrong value fails at plan, not when an alert fires (README, step 3).

mock_provider "grafana" {
  source = "./tests/mocks"
}

mock_provider "grafana" {
  alias = "stack"
}

variables {
  cloud_access_policy_token = "glc_test"
  stack_slug                = "universiteams"
  telegram_bot_token        = "123456789:test"
  telegram_chat_id          = "-1001234567890"
  alert_emails              = ["alerts@example.com"]
}

run "valid_channels_plan" {
  command = plan
}

run "a_person_s_chat_id_is_refused" {
  command = plan

  variables {
    telegram_chat_id = "123456789"
  }

  expect_failures = [var.telegram_chat_id]
}

run "a_token_without_the_bot_id_is_refused" {
  command = plan

  variables {
    telegram_bot_token = "only-the-secret-part"
  }

  expect_failures = [var.telegram_bot_token]
}

run "no_email_address_is_refused" {
  command = plan

  variables {
    alert_emails = []
  }

  expect_failures = [var.alert_emails]
}

run "a_malformed_email_address_is_refused" {
  command = plan

  variables {
    alert_emails = ["alerts.example.com"]
  }

  expect_failures = [var.alert_emails]
}
