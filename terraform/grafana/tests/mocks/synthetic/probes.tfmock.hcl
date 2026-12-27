# The public probes the mocked grafana.synthetic provider returns to every test file.

mock_data "grafana_synthetic_monitoring_probes" {
  defaults = {
    probes = {
      Frankfurt = 1
      Ohio      = 2
      Oregon    = 3
      SaoPaulo  = 4
    }
  }
}
