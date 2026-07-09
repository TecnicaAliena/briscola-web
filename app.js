(function () {
  const state = {
    snapshot: null,
    derived: null,
    filters: {
      year: "all",
      dayId: "latest",
      playerId: "all",
    },
    adminMode: false,
    syncToken: localStorage.getItem("briscola_sync_token") || "",
    syncUrl: localStorage.getItem("briscola_sync_url") || "",
  };

  const elements = {
    backupStatus: document.getElementById("backup-status"),
    yearFilter: document.getElementById("year-filter"),
    dayFilter: document.getElementById("day-filter"),
    playerFilter: document.getElementById("player-filter"),
    summaryCards: document.getElementById("summary-cards"),
    specialRankings: document.getElementById("special-rankings"),
    leaderboard: document.getElementById("leaderboard"),
    playerFocus: document.getElementById("player-focus"),
    dayDetail: document.getElementById("day-detail"),
    dailyResults: document.getElementById("daily-results"),
  };

  elements.yearFilter.addEventListener("change", function () {
    state.filters.year = elements.yearFilter.value;
    render();
  });

  elements.dayFilter.addEventListener("change", function () {
    state.filters.dayId = elements.dayFilter.value;
    renderDayDetail();
  });

  elements.playerFilter.addEventListener("change", function () {
    state.filters.playerId = elements.playerFilter.value;
    renderPlayerFocus();
  });

  bootstrap();

  function bootstrap() {
    const configUrl = window.BRISCOLA_CONFIG && window.BRISCOLA_CONFIG.backupUrl
      ? String(window.BRISCOLA_CONFIG.backupUrl).trim()
      : "";
    if (configUrl) {
      loadFromUrl(configUrl);
    } else {
      setStatus("Config mancante: imposta backupUrl in docs/config.js.");
      renderEmpty();
    }
    checkSavedAdmin();
  }

  async function loadFromUrl(url) {
    setStatus("Caricamento backup in corso...");
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      const parsed = await response.json();
      applySnapshot(parsed, "Backup caricato da URL pubblica.");
    } catch (error) {
      setStatus("Impossibile caricare il backup dalla URL configurata.");
      renderEmpty();
    }
  }

  function applySnapshot(snapshot, statusMessage) {
    state.snapshot = snapshot;
    state.derived = deriveDataset(snapshot);
    populateFilters();
    render();
    setStatus(statusMessage + " Ultimo backup: " + formatDateTime(snapshot.generatedAtEpochMillis));
  }

  function deriveDataset(snapshot) {
    const players = Array.isArray(snapshot.players) ? snapshot.players.slice() : [];
    const daySessions = Array.isArray(snapshot.daySessions) ? snapshot.daySessions.slice() : [];
    const presences = Array.isArray(snapshot.dayPresences) ? snapshot.dayPresences.slice() : [];
    const hands = Array.isArray(snapshot.hands) ? snapshot.hands.slice() : [];
    const handPlayers = Array.isArray(snapshot.handPlayers) ? snapshot.handPlayers.slice() : [];
    const scoreDeltas = Array.isArray(snapshot.scoreDeltas) ? snapshot.scoreDeltas.slice() : [];

    const playersById = indexBy(players, "id");
    const handPlayersByHandId = groupBy(handPlayers, "handId");
    const scoreDeltasByHandId = groupBy(scoreDeltas, "handId");
    const handsByDayId = groupBy(hands, "daySessionId");
    const presencesByDayId = groupBy(presences, "daySessionId");

    const daySummaries = daySessions.map(function (day) {
      const dayHands = sortByNumber(handsByDayId.get(day.id) || [], "handIndex");
      const dayPresences = sortByNumber(presencesByDayId.get(day.id) || [], "joinOrder");
      const totalsByPlayerId = new Map();

      dayHands.forEach(function (hand) {
        (scoreDeltasByHandId.get(hand.id) || []).forEach(function (delta) {
          const current = totalsByPlayerId.get(delta.playerId) || 0;
          totalsByPlayerId.set(delta.playerId, current + delta.delta);
        });
      });

      const multiplier = day.scoreMultiplier || 1;
      const ranking = dayPresences.map(function (presence) {
        const player = playersById.get(presence.playerId);
        const baseTotal = totalsByPlayerId.get(presence.playerId) || 0;
        return {
          playerId: presence.playerId,
          nickname: player ? player.nickname : "#" + presence.playerId,
          total: baseTotal * multiplier,
          joinOrder: presence.joinOrder,
        };
      }).sort(function (left, right) {
        if (right.total !== left.total) {
          return right.total - left.total;
        }
        return left.joinOrder - right.joinOrder;
      });

      const detailedHands = dayHands.map(function (hand) {
        const playerIds = sortByNumber(handPlayersByHandId.get(hand.id) || [], "seatOrder")
          .map(function (entry) {
            return entry.playerId;
          });
        const deltas = (scoreDeltasByHandId.get(hand.id) || []).map(function (delta) {
          return {
            playerId: delta.playerId,
            nickname: playerName(playersById, delta.playerId),
            delta: delta.delta,
          };
        }).sort(function (left, right) {
          return right.delta - left.delta;
        });

        return {
          id: hand.id,
          handIndex: hand.handIndex,
          callBand: hand.callBand,
          result: hand.result,
          volata: hand.volata,
          callerPlayerId: hand.callerPlayerId,
          partnerPlayerId: hand.partnerPlayerId || null,
          callerName: playerName(playersById, hand.callerPlayerId),
          partnerName: hand.partnerPlayerId ? playerName(playersById, hand.partnerPlayerId) : null,
          playerIds: playerIds,
          players: playerIds.map(function (playerId) {
            return playerName(playersById, playerId);
          }),
          deltas: deltas,
        };
      });

      const date = day.date || "";
      return {
        id: day.id,
        date: date,
        year: date.slice(0, 4) || "n/a",
        title: day.title || "",
        scoreMultiplier: multiplier,
        hands: detailedHands,
        ranking: ranking,
        presenceNames: dayPresences.map(function (presence) {
          return playerName(playersById, presence.playerId);
        }),
        presenceCount: dayPresences.length,
        handCount: dayHands.length,
      };
    }).sort(function (left, right) {
      return right.date.localeCompare(left.date) || (right.id - left.id);
    });

    return {
      players: players,
      playersById: playersById,
      daySummaries: daySummaries,
      generatedAtEpochMillis: snapshot.generatedAtEpochMillis || null,
    };
  }

  function populateFilters() {
    const derived = state.derived;
    const years = Array.from(new Set(derived.daySummaries.map(function (day) {
      return day.year;
    }))).sort().reverse();
    const players = derived.players.slice().sort(function (left, right) {
      return left.nickname.localeCompare(right.nickname);
    });

    setSelectOptions(elements.yearFilter, [{ value: "all", label: "Tutti gli anni" }].concat(
      years.map(function (year) {
        return { value: year, label: year };
      })
    ));

    setSelectOptions(elements.playerFilter, [{ value: "all", label: "Nessun focus" }].concat(
      players.map(function (player) {
        return { value: String(player.id), label: player.nickname };
      })
    ));

    if (state.filters.year !== "all" && years.indexOf(state.filters.year) === -1) {
      state.filters.year = "all";
    }
    if (state.filters.playerId !== "all" && !derived.playersById.has(Number(state.filters.playerId))) {
      state.filters.playerId = "all";
    }

    populateDayFilter();
    elements.yearFilter.value = state.filters.year;
    elements.playerFilter.value = state.filters.playerId;
  }

  function populateDayFilter() {
    const filteredDays = getFilteredDays();
    const options = [{ value: "latest", label: "Ultima giornata nel filtro" }].concat(
      filteredDays.map(function (day) {
        const label = day.title ? day.date + " - " + day.title : day.date + " - " + day.handCount + " mani";
        return { value: String(day.id), label: label };
      })
    );
    setSelectOptions(elements.dayFilter, options);
    const validValues = options.map(function (option) { return option.value; });
    if (validValues.indexOf(state.filters.dayId) === -1) {
      state.filters.dayId = "latest";
    }
    elements.dayFilter.value = state.filters.dayId;
  }

  function render() {
    populateDayFilter();
    renderSummaryCards();
    renderSpecialRankings();
    renderLeaderboard();
    renderPlayerFocus();
    renderDayDetail();
    renderDailyResults();
  }

  function renderEmpty() {
    const emptyMarkup = '<div class="empty-state">Nessun dataset caricato.</div>';
    elements.summaryCards.innerHTML = "";
    elements.specialRankings.innerHTML = emptyMarkup;
    elements.leaderboard.innerHTML = emptyMarkup;
    elements.playerFocus.innerHTML = emptyMarkup;
    elements.dayDetail.innerHTML = emptyMarkup;
    elements.dailyResults.innerHTML = emptyMarkup;
  }

  function renderSummaryCards() {
    const filteredDays = getFilteredDays();
    const totalHands = filteredDays.reduce(function (sum, day) { return sum + day.handCount; }, 0);
    const activePlayers = new Set();
    filteredDays.forEach(function (day) {
      day.ranking.forEach(function (entry) {
        if (entry.total !== 0) {
          activePlayers.add(entry.playerId);
        }
      });
    });
    const eventDays = filteredDays.filter(function (day) {
      return day.scoreMultiplier > 1;
    }).length;
    const latestDay = filteredDays[0] || null;

    const cards = [
      {
        label: "Giornate",
        value: filteredDays.length,
        detail: latestDay ? "Ultima: " + latestDay.date : "Nessuna giornata nel filtro",
      },
      {
        label: "Mani registrate",
        value: totalHands,
        detail: "Somma delle mani nelle giornate filtrate",
      },
      {
        label: "Giocatori attivi",
        value: activePlayers.size,
        detail: "Solo chi ha mosso il punteggio nel filtro",
      },
      {
        label: "Giornate evento",
        value: eventDays,
        detail: "Moltiplicatore > 1",
      },
    ];

    elements.summaryCards.innerHTML = cards.map(function (card) {
      return (
        '<article class="card">' +
          '<div class="card-label">' + escapeHtml(card.label) + "</div>" +
          '<div class="card-value">' + escapeHtml(String(card.value)) + "</div>" +
          '<div class="card-detail">' + escapeHtml(card.detail) + "</div>" +
        "</article>"
      );
    }).join("");
  }

  function renderLeaderboard() {
    const rows = buildLeaderboardRows();
    if (!rows.length) {
      elements.leaderboard.innerHTML = '<div class="empty-state">Nessun dato disponibile per il filtro selezionato.</div>';
      return;
    }

    const html = [
      "<table>",
      "<thead><tr><th>#</th><th>Giocatore</th><th class=\"num\">Punti</th><th class=\"num\">Giornate</th></tr></thead>",
      "<tbody>",
    ];
    rows.forEach(function (row, index) {
      html.push(
        "<tr>" +
          "<td>" + (index + 1) + "</td>" +
          "<td>" + escapeHtml(row.nickname) + "</td>" +
          '<td class="num ' + scoreClass(row.total) + '">' + formatSigned(row.total) + "</td>" +
          '<td class="num">' + row.daysPlayed + "</td>" +
        "</tr>"
      );
    });
    html.push("</tbody></table>");
    elements.leaderboard.innerHTML = html.join("");
  }

  function renderSpecialRankings() {
    const rankings = buildSpecialRankings();
    if (!rankings.length) {
      elements.specialRankings.innerHTML = '<div class="empty-state">Nessun dato disponibile per le classifiche speciali.</div>';
      return;
    }

    elements.specialRankings.innerHTML = rankings.map(function (ranking) {
      const leaderMarkup = ranking.rows[0]
        ? (
          '<div class="special-leader">' +
            '<span class="leader-label">Leader</span>' +
            '<strong>' + escapeHtml(ranking.rows[0].nickname) + '</strong>' +
            '<span>' + escapeHtml(formatPercent(ranking.rows[0].ratio)) + "</span>" +
          "</div>"
        )
        : '<div class="empty-state compact-empty">Soglia minima non raggiunta nel filtro.</div>';

      const tableMarkup = ranking.rows.length
        ? (
          "<table><thead><tr><th>#</th><th>Giocatore</th><th class=\"num\">%</th><th class=\"num\">Valori</th></tr></thead><tbody>" +
          ranking.rows.slice(0, 8).map(function (row, index) {
            return (
              "<tr>" +
                "<td>" + (index + 1) + "</td>" +
                "<td>" + escapeHtml(row.nickname) + "</td>" +
                '<td class="num">' + escapeHtml(formatPercent(row.ratio)) + "</td>" +
                '<td class="num">' + escapeHtml(row.numerator + "/" + row.denominator) + "</td>" +
              "</tr>"
            );
          }).join("") +
          "</tbody></table>"
        )
        : "";

      return (
        '<article class="special-card">' +
          '<div class="panel-head special-head">' +
            "<div>" +
              "<h3>" + escapeHtml(ranking.title) + "</h3>" +
              '<p>' + escapeHtml(ranking.description) + "</p>" +
            "</div>" +
            '<span class="badge neutral-badge">min 10</span>' +
          "</div>" +
          leaderMarkup +
          tableMarkup +
        "</article>"
      );
    }).join("");
  }

  function renderPlayerFocus() {
    const filteredDays = getFilteredDays().slice().reverse();
    const leaderboard = buildLeaderboardRows();
    const playerId = state.filters.playerId === "all"
      ? (leaderboard[0] ? leaderboard[0].playerId : null)
      : Number(state.filters.playerId);

    if (!playerId) {
      elements.playerFocus.innerHTML = '<div class="empty-state">Seleziona un giocatore o carica una classifica valida.</div>';
      return;
    }

    const player = state.derived.playersById.get(playerId);
    const series = filteredDays.map(function (day) {
      const entry = day.ranking.find(function (item) { return item.playerId === playerId; });
      return {
        label: day.date,
        value: entry ? entry.total : 0,
      };
    });

    if (!series.length) {
      elements.playerFocus.innerHTML = '<div class="empty-state">Nessuna giornata disponibile per questo filtro.</div>';
      return;
    }

    const total = series.reduce(function (sum, entry) { return sum + entry.value; }, 0);
    const best = series.reduce(function (max, entry) { return Math.max(max, entry.value); }, series[0].value);
    const worst = series.reduce(function (min, entry) { return Math.min(min, entry.value); }, series[0].value);

    elements.playerFocus.innerHTML = [
      '<div class="sparkline-wrap">',
      '<div class="legend-row"><span class="badge">' + escapeHtml(player ? player.nickname : "Giocatore") + '</span>' +
        '<span>Totale filtro: <strong>' + escapeHtml(formatSigned(total)) + '</strong></span>' +
        '<span>Picco: <strong>' + escapeHtml(formatSigned(best)) + '</strong></span>' +
        '<span>Minimo: <strong>' + escapeHtml(formatSigned(worst)) + '</strong></span></div>',
      renderSparkline(series),
      '<table><thead><tr><th>Data</th><th class="num">Punti</th></tr></thead><tbody>' +
        series.slice().reverse().map(function (entry) {
          return '<tr><td>' + escapeHtml(entry.label) + '</td><td class="num ' + scoreClass(entry.value) + '">' + escapeHtml(formatSigned(entry.value)) + '</td></tr>';
        }).join("") +
      "</tbody></table>",
      "</div>",
    ].join("");
  }

  function renderDayDetail() {
    const day = getSelectedDay();
    if (!day) {
      elements.dayDetail.innerHTML = '<div class="empty-state">Nessuna giornata disponibile.</div>';
      return;
    }

    const meta = [
      '<span class="badge">' + escapeHtml(day.date) + "</span>",
      '<span class="badge">x' + escapeHtml(String(day.scoreMultiplier)) + "</span>",
      '<span class="badge">' + escapeHtml(String(day.handCount)) + " mani</span>",
      '<span class="badge">' + escapeHtml(String(day.presenceCount)) + " presenti</span>",
    ];

    const rankingRows = day.ranking.map(function (entry, index) {
      return (
        "<tr>" +
          "<td>" + (index + 1) + "</td>" +
          "<td>" + escapeHtml(entry.nickname) + "</td>" +
          '<td class="num ' + scoreClass(entry.total) + '">' + escapeHtml(formatSigned(entry.total)) + "</td>" +
        "</tr>"
      );
    }).join("");

    const hands = day.hands.map(function (hand) {
      const partner = hand.partnerName ? "SO=" + hand.partnerName : "IN MANO";
      const deltas = hand.deltas.map(function (entry) {
        return entry.nickname + " " + formatSigned(entry.delta);
      }).join(" | ");
      return (
        '<div class="hand-item">' +
          '<strong>#' + hand.handIndex + " " + escapeHtml(hand.callBand) + "</strong>" +
          "<div>" + escapeHtml("CH=" + hand.callerName + " " + partner + " " + hand.result + (hand.volata ? " VOL" : "")) + "</div>" +
          '<div class="muted">' + escapeHtml("Giocatori: " + hand.players.join(", ")) + "</div>" +
          '<div class="muted">' + escapeHtml("Delta base mano: " + deltas) + "</div>" +
        "</div>"
      );
    }).join("");

    let adminControls = "";
    if (state.adminMode) {
      adminControls = '<div class="day-admin-actions" style="margin-bottom: 14px; display: flex; flex-wrap: wrap; gap: 8px;">' +
        '<button id="btn-add-hand" class="admin-action-btn primary-action">+ Nuova mano</button>' +
        '<button id="btn-add-presence" class="admin-action-btn secondary-action">+ Aggiungi presente</button>' +
        '<button id="btn-undo-hand" class="admin-action-btn danger-action" ' + (day.hands.length === 0 ? "disabled" : "") + '>Annulla ultima mano</button>' +
        '<button id="btn-edit-multiplier" class="admin-action-btn secondary-action">Multiplier: x' + day.scoreMultiplier + '</button>' +
        '<button id="btn-delete-day" class="admin-action-btn danger-action">Elimina giornata</button>' +
      '</div>';
    }

    elements.dayDetail.innerHTML = [
      '<h3>' + escapeHtml(day.title || ("Giornata " + day.date)) + "</h3>",
      '<div class="day-meta">' + meta.join("") + "</div>",
      adminControls,
      '<p class="muted">Presenti: ' + escapeHtml(day.presenceNames.join(", ")) + "</p>",
      '<table><thead><tr><th>#</th><th>Giocatore</th><th class="num">Totale</th></tr></thead><tbody>' + rankingRows + "</tbody></table>",
      '<div class="panel-head" style="margin-top:20px;"><h3>Mani</h3><p>Dettaglio registrazioni della giornata</p></div>',
      '<div class="hand-list">' + hands + "</div>",
    ].join("");
  }

  function renderDailyResults() {
    const filteredDays = getFilteredDays();
    if (!filteredDays.length) {
      elements.dailyResults.innerHTML = '<div class="empty-state">Nessuna giornata nel filtro selezionato.</div>';
      return;
    }

    const html = [
      "<table>",
      "<thead><tr><th>Data</th><th>Titolo</th><th class=\"num\">Moltiplicatore</th><th class=\"num\">Mani</th><th>Leader</th></tr></thead>",
      "<tbody>",
    ];

    filteredDays.forEach(function (day) {
      const leader = day.ranking[0];
      html.push(
        "<tr>" +
          "<td>" + escapeHtml(day.date) + "</td>" +
          "<td>" + escapeHtml(day.title || "-") + "</td>" +
          '<td class="num">x' + escapeHtml(String(day.scoreMultiplier)) + "</td>" +
          '<td class="num">' + day.handCount + "</td>" +
          "<td>" + escapeHtml(leader ? (leader.nickname + " " + formatSigned(leader.total)) : "-") + "</td>" +
        "</tr>"
      );
    });

    html.push("</tbody></table>");
    elements.dailyResults.innerHTML = html.join("");
  }

  function buildLeaderboardRows() {
    const filteredDays = getFilteredDays();
    const totals = new Map();
    const daysPlayed = new Map();

    filteredDays.forEach(function (day) {
      day.ranking.forEach(function (entry) {
        const currentTotal = totals.get(entry.playerId) || 0;
        totals.set(entry.playerId, currentTotal + entry.total);
        if (entry.total !== 0) {
          const currentDays = daysPlayed.get(entry.playerId) || 0;
          daysPlayed.set(entry.playerId, currentDays + 1);
        }
      });
    });

    return state.derived.players.map(function (player) {
      return {
        playerId: player.id,
        nickname: player.nickname,
        total: totals.get(player.id) || 0,
        daysPlayed: daysPlayed.get(player.id) || 0,
      };
    }).filter(function (entry) {
      return entry.total !== 0 || entry.daysPlayed !== 0;
    }).sort(function (left, right) {
      if (right.total !== left.total) {
        return right.total - left.total;
      }
      return left.nickname.localeCompare(right.nickname);
    });
  }

  function buildSpecialRankings() {
    const minimumDenominator = 10;
    const filteredDays = getFilteredDays();
    const statsByPlayerId = new Map();

    state.derived.players.forEach(function (player) {
      statsByPlayerId.set(player.id, {
        playerId: player.id,
        nickname: player.nickname,
        playedHands: 0,
        calls: 0,
        braveCalls: 0,
        callerWins: 0,
        partnerAppearances: 0,
        partnerWins: 0,
      });
    });

    filteredDays.forEach(function (day) {
      day.hands.forEach(function (hand) {
        hand.playerIds.forEach(function (playerId) {
          const playerStats = statsByPlayerId.get(playerId);
          if (playerStats) {
            playerStats.playedHands += 1;
          }
        });

        const callerStats = statsByPlayerId.get(hand.callerPlayerId);
        if (callerStats) {
          callerStats.calls += 1;
          if (hand.callBand === "CALL70" || hand.callBand === "CALL80" || hand.callBand === "CALL90") {
            callerStats.braveCalls += 1;
          }
          if (hand.result === "WON") {
            callerStats.callerWins += 1;
          }
        }

        if (hand.partnerPlayerId) {
          const partnerStats = statsByPlayerId.get(hand.partnerPlayerId);
          if (partnerStats) {
            partnerStats.partnerAppearances += 1;
            if (hand.result === "WON") {
              partnerStats.partnerWins += 1;
            }
          }
        }
      });
    });

    return [
      {
        title: "Maggior chiamante",
        description: "Percentuale di chiamate effettuate sulle partite giocate.",
        rows: buildPercentageRows(
          statsByPlayerId,
          minimumDenominator,
          function (stats) { return stats.calls; },
          function (stats) { return stats.playedHands; }
        ),
      },
      {
        title: "Coraggio",
        description: "Percentuale di chiamate oltre il 70 sulle chiamate effettuate.",
        rows: buildPercentageRows(
          statsByPlayerId,
          minimumDenominator,
          function (stats) { return stats.braveCalls; },
          function (stats) { return stats.calls; }
        ),
      },
      {
        title: "Miglior chiamante",
        description: "Percentuale di vittorie ottenute da chiamante.",
        rows: buildPercentageRows(
          statsByPlayerId,
          minimumDenominator,
          function (stats) { return stats.callerWins; },
          function (stats) { return stats.calls; }
        ),
      },
      {
        title: "Miglior socio",
        description: "Percentuale di vittorie ottenute da socio.",
        rows: buildPercentageRows(
          statsByPlayerId,
          minimumDenominator,
          function (stats) { return stats.partnerWins; },
          function (stats) { return stats.partnerAppearances; }
        ),
      },
    ];
  }

  function buildPercentageRows(statsByPlayerId, minimumDenominator, numeratorSelector, denominatorSelector) {
    return Array.from(statsByPlayerId.values()).map(function (stats) {
      const numerator = numeratorSelector(stats);
      const denominator = denominatorSelector(stats);
      return {
        playerId: stats.playerId,
        nickname: stats.nickname,
        numerator: numerator,
        denominator: denominator,
        ratio: denominator > 0 ? numerator / denominator : 0,
      };
    }).filter(function (row) {
      return row.denominator >= minimumDenominator;
    }).sort(function (left, right) {
      if (right.ratio !== left.ratio) {
        return right.ratio - left.ratio;
      }
      if (right.denominator !== left.denominator) {
        return right.denominator - left.denominator;
      }
      return left.nickname.localeCompare(right.nickname);
    });
  }

  function getFilteredDays() {
    if (!state.derived) {
      return [];
    }
    return state.derived.daySummaries.filter(function (day) {
      return state.filters.year === "all" || day.year === state.filters.year;
    });
  }

  function getSelectedDay() {
    const filteredDays = getFilteredDays();
    if (!filteredDays.length) {
      return null;
    }
    if (state.filters.dayId === "latest") {
      return filteredDays[0];
    }
    return filteredDays.find(function (day) {
      return String(day.id) === state.filters.dayId;
    }) || filteredDays[0];
  }

  function renderSparkline(series) {
    const width = 680;
    const height = 160;
    const padding = 18;
    const values = series.map(function (entry) { return entry.value; });
    const minValue = Math.min.apply(null, values.concat([0]));
    const maxValue = Math.max.apply(null, values.concat([0]));
    const span = Math.max(1, maxValue - minValue);
    const step = series.length > 1 ? (width - padding * 2) / (series.length - 1) : 0;
    const points = series.map(function (entry, index) {
      const x = padding + step * index;
      const y = height - padding - (((entry.value - minValue) / span) * (height - padding * 2));
      return x.toFixed(2) + "," + y.toFixed(2);
    }).join(" ");

    return [
      '<svg class="sparkline" viewBox="0 0 ' + width + " " + height + '" preserveAspectRatio="none">',
      '<line x1="' + padding + '" y1="' + (height / 2) + '" x2="' + (width - padding) + '" y2="' + (height / 2) + '" stroke="rgba(35,24,13,0.12)" stroke-width="1" />',
      '<polyline fill="none" stroke="#b14923" stroke-width="4" points="' + points + '" />',
      "</svg>",
    ].join("");
  }

  // --- IMPLEMENTAZIONE GESTIONE DATI E MODALITÀ ADMIN ---

  async function verifySyncToken(url, token) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: "",
      });
      return response.status === 400 || response.status === 200;
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  function checkSavedAdmin() {
    const url = state.syncUrl || (window.BRISCOLA_CONFIG && window.BRISCOLA_CONFIG.syncUrl) || "";
    if (state.syncToken && url) {
      verifySyncToken(url, state.syncToken).then(function (valid) {
        if (valid) {
          state.adminMode = true;
          updateAdminUI();
        } else {
          state.syncToken = "";
          localStorage.removeItem("briscola_sync_token");
          updateAdminUI();
        }
      });
    }
  }

  function updateAdminUI() {
    const toggleBtn = document.getElementById("admin-mode-toggle");
    const actionsBar = document.getElementById("admin-header-actions");
    
    if (state.adminMode) {
      toggleBtn.innerHTML = "🔓 Admin Attivo";
      toggleBtn.classList.add("active");
      actionsBar.style.display = "flex";
    } else {
      toggleBtn.innerHTML = "🔒 Accedi Admin";
      toggleBtn.classList.remove("active");
      actionsBar.style.display = "none";
    }
    renderDayDetail();
  }

  async function syncDatabase() {
    const url = state.syncUrl || (window.BRISCOLA_CONFIG && window.BRISCOLA_CONFIG.syncUrl) || "";
    const token = state.syncToken;
    if (!url || !token) {
      alert("Configurazione Sync mancante o non autorizzata.");
      return;
    }
    
    state.snapshot.generatedAtEpochMillis = Date.now();
    const jsonStr = JSON.stringify(state.snapshot);
    
    setStatus("Sincronizzazione in corso...");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: jsonStr,
      });
      if (response.ok) {
        applySnapshot(state.snapshot, "Modifiche salvate e sincronizzate.");
        alert("Database sincronizzato con successo!");
      } else {
        setStatus("Errore durante la sincronizzazione: HTTP " + response.status);
        alert("Errore durante la sincronizzazione: HTTP " + response.status);
      }
    } catch (e) {
      setStatus("Impossibile connettersi al server di sincronizzazione.");
      alert("Errore di rete durante la sincronizzazione.");
    }
  }

  function computeDeltas(selectedPlayerIds, callerPlayerId, partnerPlayerId, callBand, result, volata) {
    let base = 2; // NORMAL
    if (callBand === "CALL70") base = 4;
    else if (callBand === "CALL80") base = 6;
    else if (callBand === "CALL90") base = 8;

    if (volata) base *= 2;
    if (result === "LOST") base *= -1;

    const deltas = {};
    if (partnerPlayerId !== null) {
      deltas[callerPlayerId] = base;
      deltas[partnerPlayerId] = base / 2;
      selectedPlayerIds.forEach(function (id) {
        if (id !== callerPlayerId && id !== partnerPlayerId) {
          deltas[id] = -base / 2;
        }
      });
    } else {
      deltas[callerPlayerId] = base * 2;
      selectedPlayerIds.forEach(function (id) {
        if (id !== callerPlayerId) {
          deltas[id] = -base / 2;
        }
      });
    }
    return deltas;
  }

  function addPlayer(nickname) {
    if (!nickname.trim()) return false;
    const exists = state.snapshot.players.some(function (p) {
      return p.nickname.toLowerCase() === nickname.toLowerCase().trim();
    });
    if (exists) {
      alert("Un giocatore con questo nickname esiste già!");
      return false;
    }
    const id = Math.max(0, ...state.snapshot.players.map(function (p) { return p.id; })) + 1;
    const newPlayer = {
      id: id,
      nickname: nickname.trim(),
      createdAtEpochMillis: Date.now(),
      isActive: true,
    };
    state.snapshot.players.push(newPlayer);
    applySnapshot(state.snapshot, "Giocatore aggiunto: " + nickname);
    return true;
  }

  function addDaySession(date, title, presencePlayerIds) {
    if (!date) return null;
    const id = Math.max(0, ...state.snapshot.daySessions.map(function (d) { return d.id; })) + 1;
    const newDay = {
      id: id,
      date: date,
      title: title ? title.trim() : null,
      scoreMultiplier: 1,
      createdAtEpochMillis: Date.now(),
      updatedAtEpochMillis: Date.now(),
    };
    state.snapshot.daySessions.push(newDay);
    
    presencePlayerIds.forEach(function (playerId, index) {
      const presenceId = Math.max(0, ...state.snapshot.dayPresences.map(function (p) { return p.id; })) + 1;
      const newPresence = {
        id: presenceId,
        daySessionId: id,
        playerId: Number(playerId),
        joinedAtEpochMillis: Date.now(),
        joinOrder: index,
      };
      state.snapshot.dayPresences.push(newPresence);
    });
    
    applySnapshot(state.snapshot, "Nuova giornata creata.");
    state.filters.dayId = String(id);
    render();
    return id;
  }

  function addPresence(dayId, playerId) {
    dayId = Number(dayId);
    playerId = Number(playerId);
    const dayPresences = state.snapshot.dayPresences.filter(function (p) { return p.daySessionId === dayId; });
    const exists = dayPresences.some(function (p) { return p.playerId === playerId; });
    if (exists) return false;
    
    const maxJoinOrder = dayPresences.reduce(function (max, p) { return Math.max(max, p.joinOrder); }, -1);
    const presenceId = Math.max(0, ...state.snapshot.dayPresences.map(function (p) { return p.id; })) + 1;
    
    const newPresence = {
      id: presenceId,
      daySessionId: dayId,
      playerId: playerId,
      joinedAtEpochMillis: Date.now(),
      joinOrder: maxJoinOrder + 1,
    };
    state.snapshot.dayPresences.push(newPresence);
    applySnapshot(state.snapshot, "Presente aggiunto alla giornata.");
    return true;
  }

  function deleteDaySession(dayId) {
    dayId = Number(dayId);
    const hands = state.snapshot.hands.filter(function (h) { return h.daySessionId === dayId; });
    const handIds = new Set(hands.map(function (h) { return h.id; }));
    
    state.snapshot.scoreDeltas = state.snapshot.scoreDeltas.filter(function (sd) { return !handIds.has(sd.handId); });
    state.snapshot.handPlayers = state.snapshot.handPlayers.filter(function (hp) { return !handIds.has(hp.handId); });
    state.snapshot.hands = state.snapshot.hands.filter(function (h) { return h.daySessionId !== dayId; });
    state.snapshot.dayPresences = state.snapshot.dayPresences.filter(function (p) { return p.daySessionId !== dayId; });
    state.snapshot.daySessions = state.snapshot.daySessions.filter(function (d) { return d.id !== dayId; });
    
    applySnapshot(state.snapshot, "Giornata eliminata.");
    state.filters.dayId = "latest";
    render();
  }

  function updateMultiplier(dayId, multiplier) {
    dayId = Number(dayId);
    multiplier = Math.max(1, Number(multiplier) || 1);
    const day = state.snapshot.daySessions.find(function (d) { return d.id === dayId; });
    if (day) {
      day.scoreMultiplier = multiplier;
      day.updatedAtEpochMillis = Date.now();
      applySnapshot(state.snapshot, "Moltiplicatore aggiornato a x" + multiplier);
    }
  }

  function addHand(dayId, selectedPlayerIds, callerPlayerId, partnerPlayerId, callBand, result, volata, exactCall) {
    dayId = Number(dayId);
    callerPlayerId = Number(callerPlayerId);
    partnerPlayerId = partnerPlayerId ? Number(partnerPlayerId) : null;
    selectedPlayerIds = selectedPlayerIds.map(Number);
    
    const dayHands = state.snapshot.hands.filter(function (h) { return h.daySessionId === dayId; });
    const nextHandIndex = dayHands.length + 1;
    
    const handId = Math.max(0, ...state.snapshot.hands.map(function (h) { return h.id; })) + 1;
    
    const newHand = {
      id: handId,
      daySessionId: dayId,
      handIndex: nextHandIndex,
      createdAtEpochMillis: Date.now(),
      exactCall: exactCall ? Number(exactCall) : null,
      callBand: callBand,
      result: result,
      volata: volata,
      callerPlayerId: callerPlayerId,
      partnerPlayerId: partnerPlayerId,
    };
    
    selectedPlayerIds.forEach(function (playerId, index) {
      const hpId = Math.max(0, ...state.snapshot.handPlayers.map(function (hp) { return hp.id; })) + 1;
      const newHp = {
        id: hpId,
        handId: handId,
        playerId: playerId,
        seatOrder: index,
      };
      state.snapshot.handPlayers.push(newHp);
    });
    
    const deltas = computeDeltas(selectedPlayerIds, callerPlayerId, partnerPlayerId, callBand, result, volata);
    
    Object.keys(deltas).forEach(function (playerIdStr) {
      const pId = Number(playerIdStr);
      const deltaVal = deltas[pId];
      const sdId = Math.max(0, ...state.snapshot.scoreDeltas.map(function (sd) { return sd.id; })) + 1;
      const newSd = {
        id: sdId,
        handId: handId,
        playerId: pId,
        delta: deltaVal,
      };
      state.snapshot.scoreDeltas.push(newSd);
    });
    
    state.snapshot.hands.push(newHand);
    applySnapshot(state.snapshot, "Mano #" + nextHandIndex + " salvata.");
  }

  function undoLastHand(dayId) {
    dayId = Number(dayId);
    const dayHands = state.snapshot.hands.filter(function (h) { return h.daySessionId === dayId; });
    if (dayHands.length === 0) {
      alert("Nessuna mano registrata in questa giornata!");
      return;
    }
    
    const lastHand = dayHands.reduce(function (max, h) { return h.handIndex > max.handIndex ? h : max; }, dayHands[0]);
    const handId = lastHand.id;
    
    state.snapshot.scoreDeltas = state.snapshot.scoreDeltas.filter(function (sd) { return sd.handId !== handId; });
    state.snapshot.handPlayers = state.snapshot.handPlayers.filter(function (hp) { return hp.handId !== handId; });
    state.snapshot.hands = state.snapshot.hands.filter(function (h) { return h.id !== handId; });
    
    applySnapshot(state.snapshot, "Ultima mano annullata.");
  }

  // --- ASSOCIAZIONE EVENTI E MODALI ---

  const toggleBtn = document.getElementById("admin-mode-toggle");
  const loginModal = document.getElementById("login-modal");
  const loginTokenInput = document.getElementById("login-token-input");
  const loginUrlInput = document.getElementById("login-url-input");
  const loginErrorMsg = document.getElementById("login-error-msg");
  const loginCancelBtn = document.getElementById("login-cancel-btn");
  const loginSubmitBtn = document.getElementById("login-submit-btn");

  toggleBtn.addEventListener("click", function () {
    if (state.adminMode) return;
    loginTokenInput.value = state.syncToken;
    loginUrlInput.value = state.syncUrl || (window.BRISCOLA_CONFIG && window.BRISCOLA_CONFIG.syncUrl) || "";
    loginErrorMsg.style.display = "none";
    loginModal.style.display = "flex";
  });

  loginCancelBtn.addEventListener("click", function () {
    loginModal.style.display = "none";
  });

  loginSubmitBtn.addEventListener("click", async function () {
    const token = loginTokenInput.value.trim();
    const url = loginUrlInput.value.trim();
    
    if (!token) {
      loginErrorMsg.textContent = "Token richiesto!";
      loginErrorMsg.style.display = "block";
      return;
    }
    if (!url) {
      loginErrorMsg.textContent = "URL di Sincronizzazione richiesto!";
      loginErrorMsg.style.display = "block";
      return;
    }
    
    loginErrorMsg.textContent = "Verifica in corso...";
    loginErrorMsg.style.display = "block";
    loginSubmitBtn.disabled = true;
    
    const valid = await verifySyncToken(url, token);
    loginSubmitBtn.disabled = false;
    
    if (valid) {
      state.adminMode = true;
      state.syncToken = token;
      state.syncUrl = url;
      localStorage.setItem("briscola_sync_token", token);
      localStorage.setItem("briscola_sync_url", url);
      loginModal.style.display = "none";
      updateAdminUI();
      alert("Accesso Admin riuscito!");
    } else {
      loginErrorMsg.textContent = "Token o URL non validi (HTTP 401/Errore di rete)";
      loginErrorMsg.style.display = "block";
    }
  });

  document.getElementById("admin-logout-btn").addEventListener("click", function () {
    if (confirm("Vuoi uscire dalla modalità amministratore?")) {
      state.adminMode = false;
      state.syncToken = "";
      localStorage.removeItem("briscola_sync_token");
      updateAdminUI();
    }
  });

  // Aggiungi Giocatore
  const playerModal = document.getElementById("player-modal");
  const playerNicknameInput = document.getElementById("player-nickname-input");
  const playerCancelBtn = document.getElementById("player-cancel-btn");
  const playerSubmitBtn = document.getElementById("player-submit-btn");

  document.getElementById("btn-new-player").addEventListener("click", function () {
    playerNicknameInput.value = "";
    playerModal.style.display = "flex";
  });

  playerCancelBtn.addEventListener("click", function () {
    playerModal.style.display = "none";
  });

  playerSubmitBtn.addEventListener("click", function () {
    const nick = playerNicknameInput.value.trim();
    if (!nick) {
      alert("Nickname non può essere vuoto!");
      return;
    }
    if (addPlayer(nick)) {
      playerModal.style.display = "none";
    }
  });

  // Creazione Nuova Giornata
  const dayModal = document.getElementById("day-modal");
  const dayDateInput = document.getElementById("day-date-input");
  const dayTitleInput = document.getElementById("day-title-input");
  const dayPresencesList = document.getElementById("day-presences-list");
  const dayCancelBtn = document.getElementById("day-cancel-btn");
  const daySubmitBtn = document.getElementById("day-submit-btn");

  document.getElementById("btn-new-day").addEventListener("click", function () {
    const today = new Date().toISOString().slice(0, 10);
    dayDateInput.value = today;
    dayTitleInput.value = "";
    
    const activePlayers = state.snapshot.players.filter(function (p) {
      return p.isActive !== false;
    }).sort(function (a, b) {
      return a.nickname.localeCompare(b.nickname);
    });
    
    dayPresencesList.innerHTML = activePlayers.map(function (p) {
      const isDefaultChecked = p.id <= 11; 
      return '<label style="display: flex; align-items: center; gap: 8px; margin: 4px 0; cursor: pointer;">' +
        '<input type="checkbox" name="new-day-presence" value="' + p.id + '" ' + (isDefaultChecked ? "checked" : "") + ' />' +
        '<span>' + escapeHtml(p.nickname) + '</span>' +
      '</label>';
    }).join("");
    
    dayModal.style.display = "flex";
  });

  dayCancelBtn.addEventListener("click", function () {
    dayModal.style.display = "none";
  });

  daySubmitBtn.addEventListener("click", function () {
    const date = dayDateInput.value;
    const title = dayTitleInput.value.trim();
    if (!date) {
      alert("Data richiesta!");
      return;
    }
    const exists = state.snapshot.daySessions.some(function (d) { return d.date === date; });
    if (exists) {
      if (!confirm("Esiste già una giornata registrata in data " + date + ". Vuoi crearne un'altra comunque?")) {
        return;
      }
    }
    
    const checkedBoxes = dayPresencesList.querySelectorAll('input[name="new-day-presence"]:checked');
    const checkedIds = Array.from(checkedBoxes).map(function (cb) { return Number(cb.value); });
    
    if (checkedIds.length < 5) {
      alert("Seleziona almeno 5 giocatori presenti!");
      return;
    }
    
    const newDayId = addDaySession(date, title, checkedIds);
    if (newDayId) {
      dayModal.style.display = "none";
    }
  });

  // Aggiungi Presente alla Giornata
  const presenceModal = document.getElementById("presence-modal");
  const presencePlayerSelect = document.getElementById("presence-player-select");
  const presenceCancelBtn = document.getElementById("presence-cancel-btn");
  const presenceSubmitBtn = document.getElementById("presence-submit-btn");

  function openAddPresenceModal() {
    const day = getSelectedDay();
    if (!day) return;
    
    const presentIds = new Set(state.snapshot.dayPresences.filter(function (p) { return p.daySessionId === day.id; }).map(function (p) { return p.playerId; }));
    const activeNonPresent = state.snapshot.players.filter(function (p) {
      return p.isActive !== false && !presentIds.has(p.id);
    }).sort(function (a, b) {
      return a.nickname.localeCompare(b.nickname);
    });
      
    if (activeNonPresent.length === 0) {
      alert("Tutti i giocatori attivi sono già presenti in questa giornata!");
      return;
    }
    
    presencePlayerSelect.innerHTML = activeNonPresent.map(function (p) {
      return '<option value="' + p.id + '">' + escapeHtml(p.nickname) + '</option>';
    }).join("");
    
    presenceModal.style.display = "flex";
  }

  presenceCancelBtn.addEventListener("click", function () {
    presenceModal.style.display = "none";
  });

  presenceSubmitBtn.addEventListener("click", function () {
    const day = getSelectedDay();
    if (!day) return;
    
    const playerId = Number(presencePlayerSelect.value);
    if (addPresence(day.id, playerId)) {
      presenceModal.style.display = "none";
    }
  });

  // Nuova Mano - Gestione Step e Inserimento
  const handModal = document.getElementById("hand-modal");
  const handModalTitle = document.getElementById("hand-modal-title");
  const handStepPlayers = document.getElementById("hand-step-players");
  const handPlayersCheckboxes = document.getElementById("hand-players-checkboxes");
  const handPlayersCount = document.getElementById("hand-players-count");
  const handCancelBtn = document.getElementById("hand-cancel-btn");
  const handNextBtn = document.getElementById("hand-next-btn");
  const handStepDetails = document.getElementById("hand-step-details");
  const handCallerRadios = document.getElementById("hand-caller-radios");
  const handPartnerRadios = document.getElementById("hand-partner-radios");
  const handBackBtn = document.getElementById("hand-back-btn");
  const handSubmitBtn = document.getElementById("hand-submit-btn");

  let handModalSelectedIds = [];
  let handModalCallBand = "NORMAL";
  let handModalResult = "WON";
  let handModalVolata = false;

  function openNewHandModal() {
    const day = getSelectedDay();
    if (!day) return;
    
    handModalTitle.textContent = "Nuova Mano (Mano #" + (day.handCount + 1) + ")";
    
    handStepPlayers.style.display = "block";
    handStepDetails.style.display = "none";
    
    const dayPresences = state.snapshot.dayPresences.filter(function (p) { return p.daySessionId === day.id; });
    const presentPlayers = dayPresences.map(function (p) { return state.derived.playersById.get(p.playerId); }).filter(Boolean);
    presentPlayers.sort(function (a, b) { return a.nickname.localeCompare(b.nickname); });
    
    const defaultSelected = new Set();
    const dayHands = state.snapshot.hands.filter(function (h) { return h.daySessionId === day.id; });
    if (dayHands.length > 0) {
      const lastHand = dayHands.reduce(function (max, h) { return h.handIndex > max.handIndex ? h : max; }, dayHands[0]);
      const lastHandPlayers = state.snapshot.handPlayers.filter(function (hp) { return hp.handId === lastHand.id; });
      lastHandPlayers.forEach(function (hp) { defaultSelected.add(hp.playerId); });
    }
    
    if (defaultSelected.size === 0 && presentPlayers.length === 5) {
      presentPlayers.forEach(function (p) { defaultSelected.add(p.id); });
    }
    
    handPlayersCheckboxes.innerHTML = presentPlayers.map(function (p) {
      const isChecked = defaultSelected.has(p.id);
      return '<label class="checkbox-label" style="display: flex; align-items: center; gap: 8px; margin: 4px 0; cursor: pointer; padding: 6px; border-radius: 6px;">' +
        '<input type="checkbox" name="hand-player-cb" value="' + p.id + '" ' + (isChecked ? "checked" : "") + ' />' +
        '<span>' + escapeHtml(p.nickname) + '</span>' +
      '</label>';
    }).join("");
    
    updateHandPlayersCount();
    
    const checkboxes = handPlayersCheckboxes.querySelectorAll('input[name="hand-player-cb"]');
    checkboxes.forEach(function (cb) {
      cb.addEventListener("change", function () {
        const checked = handPlayersCheckboxes.querySelectorAll('input[name="hand-player-cb"]:checked');
        if (checked.length > 5) {
          cb.checked = false;
          alert("Puoi selezionare al massimo 5 giocatori!");
          return;
        }
        updateHandPlayersCount();
      });
    });
    
    handModalCallBand = "NORMAL";
    handModalResult = "WON";
    handModalVolata = false;
    
    updateParameterButtons();
    handModal.style.display = "flex";
  }

  function updateHandPlayersCount() {
    const checked = handPlayersCheckboxes.querySelectorAll('input[name="hand-player-cb"]:checked');
    handPlayersCount.textContent = "Selezionati: " + checked.length + "/5";
    handNextBtn.disabled = checked.length !== 5;
  }

  handCancelBtn.addEventListener("click", function () {
    handModal.style.display = "none";
  });

  handNextBtn.addEventListener("click", function () {
    const checked = handPlayersCheckboxes.querySelectorAll('input[name="hand-player-cb"]:checked');
    handModalSelectedIds = Array.from(checked).map(function (cb) { return Number(cb.value); });
    
    if (handModalSelectedIds.length !== 5) return;
    
    const playersInHand = handModalSelectedIds.map(function (id) { return state.derived.playersById.get(id); }).filter(Boolean);
    playersInHand.sort(function (a, b) { return a.nickname.localeCompare(b.nickname); });
    
    handCallerRadios.innerHTML = playersInHand.map(function (p) {
      return '<label style="display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 6px; border-radius: 6px; background: rgba(255,255,255,0.4); border: 1px solid var(--line);">' +
        '<input type="radio" name="hand-caller-radio" value="' + p.id + '" />' +
        '<span>' + escapeHtml(p.nickname) + '</span>' +
      '</label>';
    }).join("");
    
    const callerRadios = handCallerRadios.querySelectorAll('input[name="hand-caller-radio"]');
    callerRadios.forEach(function (cr) {
      cr.addEventListener("change", function () {
        const callerId = Number(cr.value);
        updatePartnerList(playersInHand, callerId);
      });
    });
    
    if (callerRadios.length > 0) {
      callerRadios[0].checked = true;
      callerRadios[0].dispatchEvent(new Event("change"));
    }
    
    handStepPlayers.style.display = "none";
    handStepDetails.style.display = "block";
  });

  function updatePartnerList(playersInHand, callerId) {
    const partners = playersInHand.filter(function (p) { return p.id !== callerId; });
    
    handPartnerRadios.innerHTML = '<label style="display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 6px; border-radius: 6px; background: rgba(255,255,255,0.4); border: 1px solid var(--line);">' +
      '<input type="radio" name="hand-partner-radio" value="" checked />' +
      '<span>In mano (Nessuno)</span>' +
    '</label>' + partners.map(function (p) {
      return '<label style="display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 6px; border-radius: 6px; background: rgba(255,255,255,0.4); border: 1px solid var(--line);">' +
        '<input type="radio" name="hand-partner-radio" value="' + p.id + '" />' +
        '<span>' + escapeHtml(p.nickname) + '</span>' +
      '</label>';
    }).join("");
  }

  handBackBtn.addEventListener("click", function () {
    handStepPlayers.style.display = "block";
    handStepDetails.style.display = "none";
  });

  const bandGroup = document.getElementById("hand-band-group");
  bandGroup.addEventListener("click", function (e) {
    const btn = e.target.closest(".band-btn");
    if (!btn) return;
    bandGroup.querySelectorAll(".band-btn").forEach(function (b) { b.classList.remove("active"); });
    btn.classList.add("active");
    handModalCallBand = btn.dataset.band;
  });

  const resultGroup = document.getElementById("hand-result-group");
  resultGroup.addEventListener("click", function (e) {
    const btn = e.target.closest(".outcome-btn");
    if (!btn) return;
    resultGroup.querySelectorAll(".outcome-btn").forEach(function (b) { b.classList.remove("active"); });
    btn.classList.add("active");
    handModalResult = btn.dataset.result;
  });

  const volataGroup = document.getElementById("hand-volata-group");
  volataGroup.addEventListener("click", function (e) {
    const btn = e.target.closest(".volata-btn");
    if (!btn) return;
    volataGroup.querySelectorAll(".volata-btn").forEach(function (b) { b.classList.remove("active"); });
    btn.classList.add("active");
    handModalVolata = btn.dataset.volata === "true";
  });

  function updateParameterButtons() {
    bandGroup.querySelectorAll(".band-btn").forEach(function (b) {
      if (b.dataset.band === handModalCallBand) b.classList.add("active");
      else b.classList.remove("active");
    });
    resultGroup.querySelectorAll(".outcome-btn").forEach(function (b) {
      if (b.dataset.result === handModalResult) b.classList.add("active");
      else b.classList.remove("active");
    });
    volataGroup.querySelectorAll(".volata-btn").forEach(function (b) {
      if ((b.dataset.volata === "true") === handModalVolata) b.classList.add("active");
      else b.classList.remove("active");
    });
  }

  handSubmitBtn.addEventListener("click", function () {
    const day = getSelectedDay();
    if (!day) return;
    
    const callerRadio = handCallerRadios.querySelector('input[name="hand-caller-radio"]:checked');
    if (!callerRadio) {
      alert("Seleziona il chiamante!");
      return;
    }
    const callerId = Number(callerRadio.value);
    
    const partnerRadio = handPartnerRadios.querySelector('input[name="hand-partner-radio"]:checked');
    const partnerId = (partnerRadio && partnerRadio.value) ? Number(partnerRadio.value) : null;
    
    addHand(
      day.id,
      handModalSelectedIds,
      callerId,
      partnerId,
      handModalCallBand,
      handModalResult,
      handModalVolata,
      null
    );
    
    handModal.style.display = "none";
  });

  // Bottoni Sincronizzazione e Download
  document.getElementById("btn-sync-now").addEventListener("click", function () {
    if (confirm("Vuoi caricare il database in-memory sul cloud? Questo sovrascriverà il file online.")) {
      syncDatabase();
    }
  });

  document.getElementById("btn-download-json").addEventListener("click", function () {
    const jsonStr = JSON.stringify(state.snapshot, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "briscola_backup_" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  // Gestione click delegati nell'area Dettaglio Giornata
  elements.dayDetail.addEventListener("click", function (event) {
    const target = event.target;
    if (!target) return;
    
    if (target.id === "btn-add-hand") {
      openNewHandModal();
    } else if (target.id === "btn-add-presence") {
      openAddPresenceModal();
    } else if (target.id === "btn-undo-hand") {
      if (confirm("Sei sicuro di voler annullare l'ultima mano registrata?")) {
        const day = getSelectedDay();
        if (day) {
          undoLastHand(day.id);
        }
      }
    } else if (target.id === "btn-edit-multiplier") {
      const day = getSelectedDay();
      if (day) {
        const val = prompt("Inserisci il moltiplicatore per questa giornata (es: 1, 2, 4, 8):", day.scoreMultiplier);
        if (val !== null) {
          const num = parseInt(val, 10);
          if (!isNaN(num) && num > 0) {
            updateMultiplier(day.id, num);
          } else {
            alert("Valore non valido!");
          }
        }
      }
    } else if (target.id === "btn-delete-day") {
      const day = getSelectedDay();
      if (day) {
        if (confirm("Sei sicuro di voler eliminare l'intera giornata \"" + (day.title || day.date) + "\"? Questa operazione cancellerà anche tutte le mani e i punteggi ed è irreversibile!")) {
          deleteDaySession(day.id);
        }
      }
    }
  });

  function setStatus(message) {
    elements.backupStatus.textContent = message;
  }

  function setSelectOptions(selectElement, options) {
    selectElement.innerHTML = options.map(function (option) {
      return '<option value="' + escapeHtml(option.value) + '">' + escapeHtml(option.label) + "</option>";
    }).join("");
  }

  function groupBy(items, key) {
    const map = new Map();
    items.forEach(function (item) {
      const value = item[key];
      if (!map.has(value)) {
        map.set(value, []);
      }
      map.get(value).push(item);
    });
    return map;
  }

  function indexBy(items, key) {
    const map = new Map();
    items.forEach(function (item) {
      map.set(item[key], item);
    });
    return map;
  }

  function sortByNumber(items, key) {
    return items.slice().sort(function (left, right) {
      return Number(left[key] || 0) - Number(right[key] || 0);
    });
  }

  function playerName(playersById, playerId) {
    const player = playersById.get(playerId);
    return player ? player.nickname : "#" + playerId;
  }

  function formatDateTime(epochMillis) {
    if (!epochMillis) {
      return "-";
    }
    try {
      return new Intl.DateTimeFormat("it-IT", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(epochMillis));
    } catch (error) {
      return String(epochMillis);
    }
  }

  function formatSigned(value) {
    const prefix = value > 0 ? "+" : "";
    return prefix + String(value);
  }

  function formatPercent(value) {
    return (value * 100).toFixed(1).replace(".", ",") + "%";
  }

  function scoreClass(value) {
    if (value > 0) {
      return "positive";
    }
    if (value < 0) {
      return "negative";
    }
    return "";
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // --- PDF REPORT GENERATION (jsPDF + AutoTable) ---

  function truncateName(name, maxLen) {
    if (!name) return name;
    if (name.length <= maxLen) return name;
    return name.slice(0, maxLen - 1) + "...";
  }

  function generateDayPdf() {
    const day = getSelectedDay();
    if (!day || day.hands.length === 0) {
      alert("Nessuna mano registrata in questa giornata per generare il report.");
      return;
    }

    const { jsPDF } = window.jspdf;
    const participantCount = day.presenceNames.length;
    const orientation = participantCount > 5 ? "landscape" : "portrait";

    const doc = new jsPDF({
      orientation: orientation,
      unit: "mm",
      format: "a4",
    });

    // Title
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(33, 22, 13);
    doc.text("Briscola in 5 - Report giornata", 14, 22);

    // Header info
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(110, 92, 77);
    let yPos = 32;
    doc.text("Data: " + (day.date || "-"), 14, yPos);
    yPos += 6;
    doc.text("Titolo: " + (day.title || "-"), 14, yPos);
    yPos += 6;
    const totalMani = day.hands.length;
    doc.text("Numero mani: " + totalMani, 14, yPos);
    yPos += 10;

    // Check if need new page after header
    if (yPos > 250) {
      doc.addPage();
      yPos = 20;
    }

    // Ranking section
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(33, 22, 13);
    doc.text("Classifica", 14, yPos);
    yPos += 8;

    if (day.ranking.length === 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(110, 92, 77);
      doc.text("Nessun punteggio registrato.", 14, yPos);
    } else {
      day.ranking.forEach(function (entry, index) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(33, 22, 13);
        const scoreColor = entry.total > 0 ? [32, 93, 61] : (entry.total < 0 ? [110, 40, 18] : [33, 22, 13]);
        doc.setTextColor(scoreColor[0], scoreColor[1], scoreColor[2]);
        doc.text(
          (index + 1) + ". " + entry.nickname + ": " + formatSigned(entry.total),
          20,
          yPos
        );
        yPos += 6;
      });
    }

    yPos += 8;

    // Check space for cumulative table
    const rowsForTable = day.hands.length + 2; // hands + total row
    if (yPos + rowsForTable * 5 > (orientation === "landscape" ? 190 : 277)) {
      doc.addPage();
      yPos = 20;
    }

    // Cumulative table section header
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(33, 22, 13);
    doc.text("Parziale mano per mano", 14, yPos);
    yPos += 6;

    // Build cumulative data
    const presenceRows = day.ranking.map(function (r) { return r.playerId; });
    const headers = ["#"].concat(day.presenceNames.map(function (n) { return truncateName(n, 12); })).concat("TOT");

    let cumulative = {};
    presenceRows.forEach(function (pid) { cumulative[pid] = 0; });

    const rows = [];
    day.hands.forEach(function (hand) {
      hand.deltas.forEach(function (delta) {
        if (cumulative[delta.playerId] !== undefined) {
          cumulative[delta.playerId] += delta.delta;
        }
      });
      const playerValues = presenceRows.map(function (pid) { return String(cumulative[pid] || 0); });
      const handTotal = Object.values(cumulative).reduce(function (s, v) { return s + v; }, 0).toString();
      rows.push([String(hand.handIndex)].concat(playerValues).concat(handTotal));
    });

    // Total row
    const totalRowData = ["TOTALE"].concat(
      presenceRows.map(function (pid) { return String(cumulative[pid] || 0); })
    ).concat(Object.values(cumulative).reduce(function (s, v) { return s + v; }, 0).toString());
    rows.push(totalRowData);

    // Build cell styles for cumulative table (empty cells for players not yet played)
    const firstHandForPlayer = {};
    presenceRows.forEach(function (pid) {
      let found = false;
      day.hands.forEach(function (hand, idx) {
        if (!found && hand.playerIds.indexOf(pid) >= 0) {
          firstHandForPlayer[pid] = idx + 1;
          found = true;
        }
      });
      if (!found) firstHandForPlayer[pid] = null;
    });

    const stylesByCell = {};
    rows.forEach(function (row, rowIndex) {
      row.forEach(function (cell, colIndex) {
        if (colIndex === 0 || colIndex === row.length - 1) return; // skip first and last column
        const playerIdx = colIndex - 1;
        const playerId = presenceRows[playerIdx];
        if (firstHandForPlayer[playerId] !== null && rowIndex < firstHandForPlayer[playerId]) {
          stylesByCell[rowIndex + "," + colIndex] = { textColor: [200, 200, 200], cellWidth: "auto", halign: "center" };
        }
      });
    });

    const customStyles = {};
    Object.keys(stylesByCell).forEach(function (key) {
      customStyles[key] = stylesByCell[key];
    });

    // Draw cumulative table with AutoTable
    doc.autoTable({
      startY: yPos,
      head: [headers],
      body: rows,
      margin: { left: 14, right: 14 },
      theme: "grid",
      headStyles: {
        fillColor: [54, 87, 65],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: participantCount > 8 ? 7 : (participantCount > 5 ? 8 : 9),
        halign: "center",
        cellWidth: "auto",
      },
      bodyStyles: {
        fontSize: participantCount > 8 ? 6.5 : (participantCount > 5 ? 7.5 : 8.5),
        halign: "center",
        cellWidth: "auto",
        textColor: [33, 22, 13],
      },
      columnStyles: {},
      didParseCell: function (data) {
        const key = data.row.index + "," + data.column.index;
        if (customStyles[key]) {
          Object.assign(data.cell.styles, customStyles[key]);
          if (customStyles[key].textColor[0] === 200) {
            data.cell.text = [" "];
          }
        }
        // Color coding for positive/negative values in body cells (skip first column "#")
        if (data.column.index !== 0 && !customStyles[key]) {
          const val = parseInt(data.cell.text[0], 10);
          if (!isNaN(val)) {
            if (val > 0) data.cell.styles.textColor = [32, 93, 61];
            else if (val < 0) data.cell.styles.textColor = [162, 74, 36];
          }
        }
        // Bold header and total row styling
        var section = data.sectionKey;
        if (section === "body" && data.row.index === rows.length - 1) {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = [243, 236, 222];
        }
      },
      didDrawPage: function (data) {
        // Footer with page number
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(
          "Pagina " + doc.internal.getNumberOfPages(),
          data.settings.margin.left,
          doc.internal.pageSize.height - 8
        );
      },
      didDrawParts: function (data) {
        // Draw border around table
      },
    });

    let pdfY = doc.lastAutoTable.finalY + 10;

    // Check if space for multiplied row and hands list
    if (pdfY > 240) {
      doc.addPage();
      pdfY = 20;
    }

    // Multiplied totals row
    if (day.scoreMultiplier > 1) {
      const isFriday = day.date && [5, 6].indexOf(new Date(day.date).getDay()) === 4;
      const noteLabel = isFriday
        ? "dai che e venerdi! Briscola a nastro!"
        : "giornata Evento";

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(33, 22, 13);
      doc.text(noteLabel, 14, pdfY);
      pdfY += 6;

      const multipliedRowData = ["x" + day.scoreMultiplier].concat(
        presenceRows.map(function (pid) { return String((cumulative[pid] || 0) * day.scoreMultiplier); })
      ).concat((Object.values(cumulative).reduce(function (s, v) { return s + v; }, 0) * day.scoreMultiplier).toString());

      const multiHeaders = ["#"].concat(day.presenceNames.map(function (n) { return truncateName(n, 12); })).concat("TOT");

      var drawMultiTable = function (yStart) {
        doc.autoTable({
          startY: yStart,
          head: [multiHeaders],
          body: [multipliedRowData],
          margin: { left: 14, right: 14 },
          theme: "grid",
          headStyles: {
            fillColor: [162, 74, 36],
            textColor: [255, 255, 255],
            fontStyle: "bold",
            fontSize: participantCount > 8 ? 7 : (participantCount > 5 ? 8 : 9),
            halign: "center",
          },
          bodyStyles: {
            fillColor: [243, 236, 222],
            fontStyle: "bold",
            fontSize: participantCount > 8 ? 7 : (participantCount > 5 ? 8 : 9),
            halign: "center",
          },
        });
      };

      drawMultiTable(pdfY);
      pdfY = doc.lastAutoTable.finalY + 12;

      // Check space for hands list after multiplied table
      if (pdfY > 240) {
        doc.addPage();
        pdfY = 20;
      }
    } else {
      pdfY += 6;
    }

    // Hands section
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(33, 22, 13);
    doc.text("Mani (" + totalMani + ")", 14, pdfY);
    pdfY += 8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(33, 22, 13);

    day.hands.sort(function (a, b) { return a.handIndex - b.handIndex; }).forEach(function (hand) {
      if (pdfY > 270) {
        doc.addPage();
        pdfY = 20;
      }
      var meta = "#${_idx} ${_band} CH=${_caller}" + (hand.partnerName ? " SO=" + hand.partnerName : " INMANO") + " ${_result}" + (hand.volata ? " VOL" : "");
      meta = meta.replace("${_idx}", hand.handIndex)
        .replace("${_band}", hand.callBand)
        .replace("${_caller}", hand.callerName)
        .replace("${_result}", hand.result === "WON" ? "V" : "P");

      // Truncate if too long
      var maxChars = orientation === "landscape" ? 72 : 56;
      if (meta.length > maxChars) {
        meta = meta.slice(0, maxChars - 3) + "...";
      }

      doc.text("  " + meta, 20, pdfY);
      pdfY += 5;
    });

    // Save PDF
    var safeDate = (day.date || "data_sconosciuta").replace(/:/g, "_").replace(/\//g, "_");
    doc.save("report_briscola_" + safeDate + ".pdf");
  }

  document.getElementById("btn-pdf-report").addEventListener("click", function () {
    generateDayPdf();
  });

})();
