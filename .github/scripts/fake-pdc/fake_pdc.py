"""Plays Grafana's side of the tunnel for pdc-agent-check.sh, inside the fake-pdc container.

  serve            Signs the agent's SSH key if it has the right token, and runs the SSH server
                   the agent connects to. Port 7000 answers anyone, as something the agent can
                   reach but the tunnel must not.
  stall            Accepts connections on SSH's port and never answers.
  ask HOST PORT    Connects to HOST:PORT through the tunnel, as Grafana does, says something and
                   prints "answered" or "refused". It fails if neither happens.
  relay HOST PORT  Listens on port 6543 and passes each connection on through the tunnel.
"""

import base64
import json
import pathlib
import socket
import ssl
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

STACK_ID = "123456"
TOKEN = "glc_right-token"
SSH_HOST = "private-datasource-connect-ci.grafana.net"
KEYS = pathlib.Path("/run/fake-pdc")
SSHD_CONFIG = f"""\
Port 22
HostKey {KEYS}/host
TrustedUserCAKeys {KEYS}/ca.pub
AuthorizedKeysFile none
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowTcpForwarding remote
ForceCommand echo 'This is Grafana Private Datasource Connect!'; exec sleep infinity
"""


class Api(BaseHTTPRequestHandler):
    """The certificate signing API."""

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        expected = "Basic " + base64.b64encode(f"{STACK_ID}:{TOKEN}".encode()).decode()
        if self.path != "/pdc/api/v1/sign-public-key" or self.headers["Authorization"] != expected:
            self.send_error(401)
            return
        (KEYS / "agent.pub").write_text(body["publicKey"])
        subprocess.run(
            ["ssh-keygen", "-q", "-s", KEYS / "ca", "-I", "agent", "-n", STACK_ID, "-V", "+1h", KEYS / "agent.pub"],
            check=True,
        )
        certificate = base64.encodebytes((KEYS / "agent-cert.pub").read_bytes()).decode()
        host_key = " ".join((KEYS / "host.pub").read_text().split()[:2])
        answer = json.dumps(
            {
                "certificate": f"-----BEGIN CERTIFICATE-----\n{certificate}-----END CERTIFICATE-----\n",
                "known_hosts": f"{SSH_HOST} {host_key}\n",
            }
        ).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(answer)))
        self.end_headers()
        self.wfile.write(answer)


def answer_anyone():
    with socket.create_server(("", 7000)) as server:
        while True:
            connection, _ = server.accept()
            with connection:
                connection.sendall(b"hello\n")


def serve():
    KEYS.mkdir(mode=0o755)
    for name in ("ca", "host"):
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", KEYS / name], check=True)
    # The agent signs in as the stack's ID. "*" is no password, but not a locked account.
    with open("/etc/passwd", "a") as passwd, open("/etc/shadow", "a") as shadow:
        passwd.write(f"{STACK_ID}:x:30001:30001::/tmp:/bin/sh\n")
        shadow.write(f"{STACK_ID}:*:20000:0:99999:7:::\n")
    (KEYS / "sshd_config").write_text(SSHD_CONFIG)

    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain("/tls/cert.pem", "/tls/key.pem")
    api = ThreadingHTTPServer(("", 443), Api)
    api.socket = context.wrap_socket(api.socket, server_side=True)
    threading.Thread(target=api.serve_forever, daemon=True).start()
    threading.Thread(target=answer_anyone, daemon=True).start()
    pathlib.Path("/tmp/ready").touch()
    subprocess.run(["/usr/sbin/sshd", "-D", "-e", "-f", KEYS / "sshd_config"], check=True)


def stall():
    connections = []
    with socket.create_server(("", 22)) as server:
        while True:
            connections.append(server.accept())


def tunnel_port():
    """The port where sshd listens for the agent's tunnel: the only one on 127.0.0.1."""
    ports = set()
    for line in pathlib.Path("/proc/net/tcp").read_text().splitlines()[1:]:
        _, local, _, state = line.split()[:4]
        address, port = local.split(":")
        if state == "0A" and address == "0100007F":
            ports.add(int(port, 16))
    if len(ports) != 1:
        sys.exit(f"Expected one tunnel, found these ports: {sorted(ports)}")
    return ports.pop()


def connect(host, port):
    """Opens a connection to host:port through the tunnel, which the agent serves as SOCKS5."""
    connection = socket.create_connection(("127.0.0.1", tunnel_port()), timeout=15)
    connection.sendall(b"\x05\x01\x00")
    if connection.recv(2, socket.MSG_WAITALL) != b"\x05\x00":
        sys.exit("The tunnel doesn't speak SOCKS5.")
    connection.sendall(b"\x05\x01\x00\x03" + bytes([len(host)]) + host.encode() + int(port).to_bytes(2))
    # ssh answers before it connects, so a refusal can also come later, as a closed connection.
    connection.recv(10, socket.MSG_WAITALL)
    return connection


def ask(host, port):
    # To Postgres, "do you speak TLS?". To the others, a line they don't understand or ignore.
    question = b"\x00\x00\x00\x08\x04\xd2\x16\x2f" if port == "5432" else b"GET /metrics HTTP/1.0\r\n\r\n"
    try:
        with connect(host, port) as connection:
            connection.sendall(question)
            answer = connection.recv(100)
    except ConnectionError:
        answer = b""
    print("answered" if answer else "refused")


def pump(source, target):
    while data := source.recv(65536):
        target.sendall(data)
    target.shutdown(socket.SHUT_WR)


def relay(host, port):
    with socket.create_server(("", 6543)) as server:
        while True:
            client, _ = server.accept()
            tunnel = connect(host, port)
            tunnel.settimeout(None)
            for ends in ((client, tunnel), (tunnel, client)):
                threading.Thread(target=pump, args=ends, daemon=True).start()


{"serve": serve, "stall": stall, "ask": ask, "relay": relay}[sys.argv[1]](*sys.argv[2:])
