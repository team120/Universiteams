variable "cloud_access_policy_token" {
  description = "The Grafana Cloud access policy token Terraform signs in with (see README)."
  type        = string
  sensitive   = true
}

variable "stack_slug" {
  description = "The Grafana Cloud stack's slug: the <slug> of https://<slug>.grafana.net."
  type        = string
}

variable "telegram_bot_token" {
  description = "The token BotFather gave the alerts bot (see README). Every alert goes to Telegram."
  type        = string
  sensitive   = true

  validation {
    condition     = can(regex("^[0-9]+:[A-Za-z0-9_-]+$", var.telegram_bot_token))
    error_message = "A Telegram bot token looks like 123456789:AA..., as BotFather gives it."
  }
}

variable "telegram_chat_id" {
  description = "The ID of the Telegram group the bot posts alerts to: negative for a group."
  type        = string

  validation {
    condition     = can(regex("^-[0-9]+$", var.telegram_chat_id))
    error_message = "A group's chat ID is a negative number, such as -1001234567890."
  }
}

variable "alert_emails" {
  description = "The addresses critical alerts also go to. Each must belong to a member of the Grafana Cloud organization (README, step 3)."
  type        = list(string)

  validation {
    condition     = length(var.alert_emails) > 0 && alltrue([for address in var.alert_emails : can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", address))])
    error_message = "List at least one email address."
  }
}
