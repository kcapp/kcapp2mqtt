const debug = require('debug')('kcapp2mqtt:main');
const _ = require('underscore');
const mqtt = require('mqtt');

const KCAPP_HOST = process.env.KCAPP_HOST || "localhost";
const KCAPP_PORT = process.env.KCAPP_PORT || 3000;
const KCAPP_PROTO = process.env.KCAPP_PROTO || "http";

const MQTT_HOST = process.env.MQTT_HOST || 'localhost';
const MQTT_PORT = process.env.MQTT_PORT || 1883;
const broker = `mqtt://${MQTT_HOST}:${MQTT_PORT}`;
debug(`MQTT base URL ${broker}`);

const mqttClient = mqtt.connect(broker, {
    username: process.env.MQTT_USERNAME || 'kcapp',
    password: process.env.MQTT_PASSWORD || 'abcd1234',
    clientId: 'kcapp2mqtt',
    clean: true,
    connectTimeout: 5000,
    reconnectPeriod: 5000
});


mqttClient.on('connect', () => {
    debug(`Connected to MQTT broker ${broker}`);
});

mqttClient.on('error', (err) => {
    debug(`MQTT connection error: ${err.code ? err.code + (err.message ? ' / ' : '') : ''}${err.message || ''}`);
    mqttClient.end();
    process.exit(1);
});

function getPlayerColor(players, playerId) {
    const player = _.findWhere(players, { player_id: playerId }).player;
    return player.color;
}

function publish(topic, payload) {
    const jsonPayload = JSON.stringify(payload);
    mqttClient.publish(topic, jsonPayload, { qos: 1 }, (err) => {
        if (err) {
            debug('Failed to publish MQTT message:', err);
            return;
        }
        debug(`Published to topic '${topic}': ${jsonPayload}`);
    });
}

const kcapp = require('kcapp-sio-client/kcapp')(KCAPP_HOST, KCAPP_PORT, "kcapp2mqtt", KCAPP_PROTO);
kcapp.connect(() => {
    kcapp.on('new_match', (data) => {
        const match = data.match;
        let payload = { match_type_id: match.match_type.id, match_mode_id: match.match_mode.id };
        publish(`kcapp/matches/${match.id}/events/match_started`, payload);

        kcapp.connectLegNamespace(match.current_leg_id, (legNs) => {
            let payload = { leg_type_id: legNs.leg.leg_type.id, starting_score: legNs.leg.starting_score };
            publish(`kcapp/matches/${match.id}/legs/${legNs.id}/events/leg_started`, payload);

            legNs.on('leg_finished', (data) => {
                const topic = `kcapp/matches/${match.id}/legs/${data.leg.id}/events/leg_finished`;

                const winnerId = data.leg.winner_player_id;
                const winnerColor = getPlayerColor(legNs.players, winnerId);
                const payload = { winner_id: winnerId, throw: _.pick(data.throw, ['first_dart', 'second_dart', 'third_dart']), player_color: winnerColor };

                publish(topic, payload);

                if (data.match.is_finished) {
                    const topic = `kcapp/matches/${data.match.id}/events/match_finished`;
                    const payload = { winner_id: data.match.winner_id, player_color: winnerColor};
                    publish(topic, payload);

                    // Disconnect from all the namespaces belonging to this match
                    // TODO There must be a better way to do this ...
                    data.match.legs.forEach(leg => {
                        legNs.socket.io.nsps[`/legs/${leg.id}`].disconnect();
                    });
                }
            });

            legNs.on('score_update', (data) => {
                let payload = {};
                let topic = `kcapp/matches/${match.id}/legs/${data.leg.id}/events/throw`;
                if (data.is_undo) {
                    topic = `kcapp/matches/${match.id}/legs/${data.leg.id}/events/undo_throw`;
                } else {
                    const visits = data.leg.visits;
                    const visit = _.pick(visits[visits.length -1], ['id','player_id','first_dart','second_dart','third_dart','is_bust', 'is_checkout','darts_thrown' ]);
                    visit.player_color = getPlayerColor(data.players, visit.player_id);

                    payload = visit;
                }
                publish(topic, payload);
            });

            legNs.on('cancelled', (data) => {
                publish(`kcapp/matches/${match.id}/legs/${match.current_leg_id}/events/leg_cancelled`, {});
                publish(`kcapp/matches/${match.id}/events/match_cancelled`, {});
            });
        });
    });
});
