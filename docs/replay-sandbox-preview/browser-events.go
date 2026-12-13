package main

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"strconv"
	"strings"

	"github.com/maxsupermanhd/wrpl-inspector/v3/wrpl/danet"
	"github.com/maxsupermanhd/wrpl-inspector/v3/wrpl/packet"
	damage "github.com/maxsupermanhd/wrpl-inspector/v3/wrpl/packet/parser/damage"
	ecs2 "github.com/maxsupermanhd/wrpl-inspector/v3/wrpl/packet/parser/ecs2"
)

func browserFocusKey(session string, uid uint64) string {
	value := sha256.Sum256([]byte("replay-focus-v1:" + session + ":" + strconv.FormatUint(uid, 10)))
	return hex.EncodeToString(value[:])
}

type browserEvent struct {
	Time   uint32 `json:"time"`
	Kind   string `json:"kind"`
	First  int32  `json:"first,omitempty"`
	Second int32  `json:"second,omitempty"`
	Player uint32 `json:"player"`
	Model  string `json:"model,omitempty"`
	Award  string `json:"award,omitempty"`
	Count  uint32 `json:"count,omitempty"`
}

var browserAwardCounts = map[string]bool{
	"defender_tank": true, "defender_ground": false,
	"global_avenge_self": false, "global_avenge_friendly": false,
	"tank_sniper_shot": false, "tank_die_hard": false,
	"tank_marked_enemy_destroyed_by_ally": true, "global_destroy_enemy_marked_by_ally": true,
	"global_kills_without_death": true,
}

func browserAwardEvent(body []byte, event browserEvent) (browserEvent, bool) {
	if len(body) < 12 || body[1] != 0 || body[2] != 0x3e || len(body) < 12+int(body[7]) {
		return event, false
	}
	end := 8 + int(body[7])
	event.Player = binary.LittleEndian.Uint32(body[3:7])
	if event.Player > 255 {
		return event, false
	}
	event.Award = strings.TrimPrefix(string(body[8:end]), "streaks/")
	count := binary.LittleEndian.Uint32(body[end:])
	switch event.Award {
	case "hidden_base_capturer", "global_base_capturer":
		event.Kind = "capture"
	case "double_kill_air", "double_kill_ground", "double_kill_ship":
		event.Kind = "double"
	case "multi_kill_air":
		if count == 2 {
			event.Kind = "double"
		} else if count >= 3 && count <= 100 {
			event.Kind, event.Count = "multi", count
		}
	default:
		if required, known := browserAwardCounts[event.Award]; known && (!required || (count >= 1 && count <= 100)) {
			event.Kind = "award"
			if required {
				event.Count = count
			}
		}
	}
	return event, event.Kind != ""
}

func browserDamageEvent(event browserEvent, from, to uint16, player uint32, model, kind string) (browserEvent, bool) {
	event.Kind, event.First, event.Second = kind, int32(from&0x7ff), int32(to&0x7ff)
	event.Player, event.Model = player, model
	return event, event.Second > 0 && event.Second < 0x7ff && player <= 255 && len(model) > 0 && len(model) <= 256 && !strings.ContainsAny(model, "\r\n\t\x00")
}

func decodeBrowserEvent(message *packet.Packet, entities *ecs2.EntityManager) (browserEvent, bool) {
	value := browserEvent{Time: message.CurrentTime}
	payload := message.PacketPayload
	if message.PacketType != 4 || len(payload) < 4 {
		return value, false
	}
	offset := 2
	var route uint64
	if payload[0] == 255 {
		reader := danet.NewBitReader(payload[2:])
		var err error
		route, err = reader.ReadCompressed()
		offset += reader.BitOffset / 8
		if err != nil || route == 0 || route > 0xffffffff || offset+2 > len(payload) {
			return value, false
		}
	} else if payload[0] != 2 || payload[1] != 0x58 {
		return value, false
	}
	body := payload[offset+2:]
	switch binary.LittleEndian.Uint16(payload[offset:]) {
	case 0xf0b1:
		if payload[1] == 0x0f && route >= 1024 && route&0x300 == 0 && len(body) == 8 && body[0] == 6 && body[1] == 0 && body[2] == 14 && body[3] == 0 && body[4] <= 1 && body[5] == 0 && body[6] == 73 && body[7] == 0 {
			unit, found := entities.GetEntity(ecs2.EntityID(route >> 10))
			if found && unit != nil && strings.Contains(unit.Template, "+player_unit") {
				uid, hasUID := ecs2.GetObjectData[int32](&unit.Data, "uid")
				player, hasPlayer := ecs2.GetObjectData[int32](&unit.Data, "unit__playerId")
				if hasUID && hasPlayer && uid > 0 && player >= 0 && player <= 255 {
					value.Kind, value.First, value.Player = "shot", uid, uint32(player)
					return value, true
				}
			}
		}
	case 0xf037:
		if route == 0 && len(body) == 8 && body[0] == 7 && body[1] == 0 && body[2] == 6 && body[7] == 0x6c {
			value.Kind = "contact"
			value.First = int32(binary.LittleEndian.Uint16(body[3:]) & 0x7ff)
			value.Second = int32(binary.LittleEndian.Uint16(body[5:]) & 0x7ff)
			return value, value.First > 0 && value.First < 0x7ff && value.Second > 0 && value.Second < 0x7ff && value.First != value.Second
		}
	case 0xf078:
		if route == 0 {
			return browserAwardEvent(body, value)
		}
	case 0xf056:
		if route == 0 {
			parsed, err := (&damage.CriticalDamageParser{}).Parse(message)
			if entry, valid := parsed.(damage.CriticalDamagePacket); err == nil && valid {
				kind := "critical"
				if entry.Fire {
					kind = "fire"
				}
				return browserDamageEvent(value, entry.PlayerUID, entry.OffendedUID, entry.PlayerPID, entry.Vehicle, kind)
			}
		}
	case 0xf157:
		if route == 0 {
			parsed, err := (&damage.SevereDamageParser{}).Parse(message)
			if entry, valid := parsed.(damage.SevereDamagePacket); err == nil && valid {
				return browserDamageEvent(value, entry.PlayerUID, entry.OffendedUID, entry.PlayerPID, entry.Vehicle, "severe")
			}
		}
	}
	return value, false
}
