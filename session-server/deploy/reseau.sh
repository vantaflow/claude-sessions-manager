#!/bin/sh
# Espace réseau « kalyxo » : 10.77.0.1 (serveur) — 10.77.0.2 (sessions).
set -eu
NS=kalyxo OUT=$(ip -4 route show default | awk '{print $5; exit}')
rule() { # table chaîne règle… : ajoutée une seule fois
  t=$1 c=$2; shift 2
  iptables -t "$t" -C "$c" "$@" 2>/dev/null || iptables -t "$t" -I "$c" "$@"
}
unrule() { t=$1 c=$2; shift 2; while iptables -t "$t" -D "$c" "$@" 2>/dev/null; do :; done; }
case "${1:-}" in
  ouvrir)
    ip netns list | grep -qw "$NS" || ip netns add "$NS"
    ip link show vkalyxo >/dev/null 2>&1 || ip link add vkalyxo type veth peer name ens0 netns "$NS"
    ip addr replace 10.77.0.1/30 dev vkalyxo; ip link set vkalyxo up
    ip -n "$NS" addr replace 10.77.0.2/30 dev ens0; ip -n "$NS" link set lo up; ip -n "$NS" link set ens0 up
    ip -n "$NS" route replace default via 10.77.0.1
    # règles posées avant d'activer le passage ; la dernière insérée est lue en premier
    iptables -P FORWARD DROP
    rule filter FORWARD -i "$OUT" -o vkalyxo -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
    rule filter FORWARD -i vkalyxo -o "$OUT" -j ACCEPT
    for n in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16; do rule filter FORWARD -i vkalyxo -d "$n" -j REJECT; done
    # depuis les sessions, le serveur lui-même n'est joignable que comme depuis Internet (sites en HTTPS)
    rule filter INPUT -i vkalyxo -j REJECT
    rule filter INPUT -i vkalyxo -p tcp -m multiport --dports 80,443 -j ACCEPT
    rule filter INPUT -i vkalyxo -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
    rule nat POSTROUTING -s 10.77.0.2/32 -o "$OUT" -j MASQUERADE
    sysctl -qw net.ipv4.ip_forward=1
    ;;
  fermer)
    sysctl -qw net.ipv4.ip_forward=0
    unrule nat POSTROUTING -s 10.77.0.2/32 -o "$OUT" -j MASQUERADE
    unrule filter FORWARD -i "$OUT" -o vkalyxo -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
    unrule filter FORWARD -i vkalyxo -o "$OUT" -j ACCEPT
    for n in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16; do unrule filter FORWARD -i vkalyxo -d "$n" -j REJECT; done
    unrule filter INPUT -i vkalyxo -j REJECT
    unrule filter INPUT -i vkalyxo -p tcp -m multiport --dports 80,443 -j ACCEPT
    unrule filter INPUT -i vkalyxo -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
    ip link del vkalyxo 2>/dev/null || true
    ip netns del "$NS" 2>/dev/null || true
    ;;
  *) echo "usage : reseau.sh ouvrir | fermer" >&2; exit 2 ;;
esac
