// Optional WebRTC integration test. This relay is for loopback tests only.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"net"
	"os"
	"os/exec"

	"github.com/pion/turn/v4"
)

func run() error {
	var key [48]byte
	if _, err := rand.Read(key[:]); err != nil {
		return err
	}
	secret := hex.EncodeToString(key[:])
	loopback := net.IPv4(127, 0, 0, 1)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	server, err := turn.NewServer(turn.ServerConfig{
		Realm:       "datatree.test",
		AuthHandler: turn.LongTermTURNRESTAuthHandler(secret, nil),
		ListenerConfigs: []turn.ListenerConfig{
			{
				Listener:          listener,
				PermissionHandler: func(_ net.Addr, peer net.IP) bool { return peer.Equal(loopback) },
				RelayAddressGenerator: &turn.RelayAddressGeneratorStatic{
					RelayAddress: loopback,
					Address:      "127.0.0.1",
				},
			},
		},
	})
	if err != nil {
		return err
	}
	defer server.Close()

	args := append([]string{"--prefix", "client", "run", "e2e", "--"}, os.Args[1:]...)
	runner := exec.Command("npm", args...)
	runner.Dir = "../.."
	runner.Stdout, runner.Stderr = os.Stdout, os.Stderr
	runner.Env = append(os.Environ(),
		fmt.Sprintf("E2E_TURN_PORT=%d", listener.Addr().(*net.TCPAddr).Port),
		"E2E_TURN_SECRET="+secret,
	)
	return runner.Run()
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
