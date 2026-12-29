variable "server_image_tag" {
  description = "Tag of the server image in the lovekeep-server repository, for example a git commit id."
  type        = string
}

variable "apple_audiences" {
  description = "Comma-separated app bundle identifiers whose Apple sign-ins the server accepts."
  type        = string
}

variable "google_audiences" {
  description = "Comma-separated Google OAuth client ids whose sign-ins the server accepts."
  type        = string
  default     = ""
}
