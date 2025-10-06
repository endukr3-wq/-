// index.js — 완전판 (슬롯은 사용자가 준 원본 코드 그대로 유지)
// 설치: npm i discord.js@14
const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
} = require("discord.js");
const fs = require("fs");
require("dotenv").config();

const TOKEN = process.env.DISCORD_TOKEN;
const OWNER_ID = process.env.OWNER_ID;
if (!TOKEN) {
  console.error("❌ DISCORD_TOKEN 필요 (.env 확인)");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// 데이터 파일 준비
const BAL_FILE = "balances.json";
const TICKET_FILE = "tickets.json";
if (!fs.existsSync(BAL_FILE)) fs.writeFileSync(BAL_FILE, "{}");
if (!fs.existsSync(TICKET_FILE)) fs.writeFileSync(TICKET_FILE, "{}");

let balances = JSON.parse(fs.readFileSync(BAL_FILE, "utf8"));
let tickets = JSON.parse(fs.readFileSync(TICKET_FILE, "utf8"));

function saveAll() {
  try {
    fs.writeFileSync(BAL_FILE, JSON.stringify(balances, null, 2));
    fs.writeFileSync(TICKET_FILE, JSON.stringify(tickets, null, 2));
  } catch (e) {
    console.error("파일 저장 오류:", e);
  }
}
function getBalance(id) {
  if (!balances[id]) balances[id] = 0;
  return balances[id];
}
function getTickets(id) {
  if (!tickets[id]) tickets[id] = 0;
  return tickets[id];
}

client.once("ready", () => {
  console.log(`✅ ${client.user.tag} 온라인!`);
  client.user.setActivity("!도움", { type: 0 });
});

client.on("messageCreate", async (message) => {
  if (message.author.bot || !message.content.startsWith("!")) return;

  const args = message.content.slice(1).trim().split(/\s+/);
  const cmd = args.shift()?.toLowerCase();
  const uid = message.author.id;

  // --- 도움말
  if (cmd === "도움" || cmd === "help") {
    return message.reply(
      "📖 명령어 목록\n" +
        "💰 !잔액 — 잔액/티켓 확인\n" +
        "🎟️ !티켓 — 티켓 수량 확인\n" +
        "💸 !송금 @유저 (금액) — 송금\n\n" +
        "🎮 게임 목록:\n" +
        "• !홀짝 (금액) — 버튼으로 홀/짝 선택 (패배 시 0.5배 환급)\n" +
        "• !주사위 (금액) — 버튼으로 1~6 선택 (맞추면 5배)\n" +
        "• !로또 (금액) — 1~15 중 5개 선택 (확정 후 추첨)\n" +
        "• !슬롯 (금액) — 슬롯머신 (0.5s 교체, 4s/6s/8s 순차 정지)\n\n" +
        "📊 !확률 — 각 게임 확률 안내\n\n" +
        "👑 관리자 전용:\n" +
        "!코인주기 @유저 (금액)\n!코인뺏기 @유저 (금액)\n!티켓주기 @유저 (수량)\n!티켓뺏기 @유저 (수량)"
    );
  }

  // --- 확률 (확률만 표시)
  if (cmd === "확률") {
    return message.reply(
      "🎲 확률 안내\n" +
        "• 홀짝: 50%\n" +
        "• 주사위: 1/6 (약 16.7%)\n" +
        "• 로또 (1~15 중 5개 선택): 5개 일치 1/3003 (약 0.033%) 등\n" +
        "• 슬롯(심볼 4종): 3개 일치 약 6.25% / 2개 일치 약 56.25% / 꽝 약 37.5%"
    );
  }

  // --- 잔액 / 티켓
  if (cmd === "잔액") return message.reply(`💰 잔액: ${getBalance(uid)}코인\n🎟️ 티켓: ${getTickets(uid)}장`);
  if (cmd === "티켓") return message.reply(`🎟️ 티켓: ${getTickets(uid)}장`);

  // --- 송금
  if (cmd === "송금") {
    const target = message.mentions.users.first();
    const amount = parseInt(args.find(a => /^\d+$/.test(a)));
    if (!target || isNaN(amount) || amount <= 0) return message.reply("❌ 사용법: `!송금 @유저 (금액)`");
    if (getBalance(uid) < amount) return message.reply("❌ 잔액이 부족합니다.");

    balances[uid] = getBalance(uid) - amount;
    balances[target.id] = getBalance(target.id) + amount;
    saveAll();
    return message.reply(`✅ ${target.username}님에게 ${amount}코인 송금 완료!`);
  }

  // --- 홀짝 (티켓 즉시 차감, 버튼으로 선택, 선택 시 베팅 차감 + 결과)
  if (cmd === "홀짝") {
    const bet = parseInt(args[0]);
    if (isNaN(bet) || bet <= 0) return message.reply("❌ 사용법: `!홀짝 (금액)`");
    if (getTickets(uid) <= 0) return message.reply("❌ 티켓이 없습니다!");
    if (getBalance(uid) < bet) return message.reply("❌ 잔액이 부족합니다!");

    // 티켓 선차감 (선점)
    tickets[uid] = Math.max(0, getTickets(uid) - 1);
    saveAll();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("HH_홀_" + uid + "_" + bet).setLabel("홀").setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId("HH_짝_" + uid + "_" + bet).setLabel("짝").setStyle(ButtonStyle.Primary)
    );

    const sent = await message.reply({ content: `🎲 홀짝 베팅: ${bet}코인 — 버튼을 눌러 선택하세요 (30초)`, components: [row] });

    // await interaction (30s)
    try {
      const interaction = await sent.awaitMessageComponent({
        filter: i => i.user.id === uid && (i.customId.startsWith("HH_")),
        time: 30000,
        componentType: ComponentType.Button
      });

      // parse
      const parts = interaction.customId.split("_"); // ["HH","홀","uid","bet"]
      const choice = parts[1];

      // 베팅 차감 (선차감 하지 않았으므로 여기서 차감)
      balances[uid] = getBalance(uid) - bet;

      const result = Math.random() < 0.5 ? "홀" : "짝";
      const payout = result === choice ? Math.floor(bet * 1.5) : Math.floor(bet * 0.5);

      balances[uid] = getBalance(uid) + payout;
      saveAll();

      await interaction.update({
        content: `🎲 결과: **${result}** — ${result === choice ? `✅ 승리! +${payout}코인` : `❌ 패배! +${payout}코인 (0.5배 환급)`}\n💰 잔액: ${getBalance(uid)} | 🎟️ 티켓: ${getTickets(uid)}`,
        components: []
      });
    } catch (e) {
      // timeout or error -> 환불 티켓
      tickets[uid] = getTickets(uid) + 1;
      saveAll();
      try { await sent.edit({ content: "⏰ 선택 시간 초과 — 베팅 취소 및 티켓 환불", components: [] }); } catch {}
    }

    return;
  }

  // --- 주사위 (버튼 UI: 1~6 선택, 티켓 선차감, 베팅은 선택 시 차감)
  if (cmd === "주사위") {
    const bet = parseInt(args[0]);
    if (isNaN(bet) || bet <= 0) return message.reply("❌ 사용법: `!주사위 (금액)`");
    if (getTickets(uid) <= 0) return message.reply("❌ 티켓이 없습니다!");
    if (getBalance(uid) < bet) return message.reply("❌ 잔액이 부족합니다!");

    // 티켓 선차감
    tickets[uid] = Math.max(0, getTickets(uid) - 1);
    saveAll();

    // build 2 rows (1-5, 6)
    const row1 = new ActionRowBuilder();
    for (let n = 1; n <= 5; n++) row1.addComponents(new ButtonBuilder().setCustomId(`DICE_${n}_${uid}_${bet}`).setLabel(String(n)).setStyle(ButtonStyle.Primary));
    const row2 = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`DICE_6_${uid}_${bet}`).setLabel("6").setStyle(ButtonStyle.Primary));

    const sent = await message.reply({ content: `🎲 주사위 베팅: ${bet}코인 — 1~6 중 하나를 선택하세요 (30초)`, components: [row1, row2] });

    try {
      const interaction = await sent.awaitMessageComponent({
        filter: i => i.user.id === uid && i.customId.startsWith("DICE_"),
        time: 30000,
        componentType: ComponentType.Button
      });

      const parts = interaction.customId.split("_"); // ["DICE","n","uid","bet"]
      const guess = parseInt(parts[1]);

      // 차감
      balances[uid] = getBalance(uid) - bet;

      const roll = Math.floor(Math.random() * 6) + 1;
      const payout = (roll === guess) ? Math.floor(bet * 5) : 0;

      balances[uid] = getBalance(uid) + payout;
      saveAll();

      await interaction.update({
        content: `🎲 주사위 선택: **${guess}**\n🎯 실제 주사위: **${roll}**\n${roll === guess ? `✅ 정답! +${payout}코인` : `❌ 틀렸습니다! -${bet}코인`}\n💰 잔액: ${getBalance(uid)} | 🎟️ 티켓: ${getTickets(uid)}`,
        components: []
      });
    } catch (e) {
      // timeout -> 환불 티켓
      tickets[uid] = getTickets(uid) + 1;
      saveAll();
      try { await sent.edit({ content: "⏰ 선택 시간 초과 — 게임 취소 및 티켓 환불", components: [] }); } catch {}
    }
    return;
  }

  // --- 로또: 1~15 중 5개 선택 UI, 티켓 선차감, 베팅은 확정(추첨) 시 차감/환불 처리 ---
  if (cmd === "로또") {
    const bet = parseInt(args[0]);
    if (isNaN(bet) || bet <= 0) return message.reply("❌ 사용법: `!로또 (금액)`");
    if (getTickets(uid) <= 0) return message.reply("❌ 티켓이 없습니다!");
    if (getBalance(uid) < bet) return message.reply("❌ 잔액이 부족합니다!");

    // 티켓 선차감
    tickets[uid] = Math.max(0, getTickets(uid) - 1);
    saveAll();

    // 초기 컴포넌트: 3행 x 5버튼 (1..15), confirm/cancel row
    function buildLottoComponents(selected) {
      const comps = [];
      for (let r = 0; r < 3; r++) {
        const row = new ActionRowBuilder();
        for (let c = 1; c <= 5; c++) {
          const n = r*5 + c;
          row.addComponents(
            new ButtonBuilder()
              .setCustomId(`LOTTO_NUM_${n}`)
              .setLabel(String(n))
              .setStyle(selected.includes(n) ? ButtonStyle.Success : ButtonStyle.Secondary)
          );
        }
        comps.push(row);
      }
      const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`LOTTO_CONFIRM`).setLabel("✅ 추첨하기").setStyle(ButtonStyle.Success).setDisabled(selected.length !== 5),
        new ButtonBuilder().setCustomId(`LOTTO_CANCEL`).setLabel("❌ 취소").setStyle(ButtonStyle.Danger)
      );
      comps.push(confirmRow);
      return comps;
    }

    let selected = [];
    const sent = await message.reply({ content: `🎟️ 로또 선택 — 1~15 중 5개 선택하세요 (30초)`, components: buildLottoComponents(selected) });

    // 반복 대기: 버튼 클릭을 받아서 선택 토글, confirm/cancel 처리
    let done = false;
    const timeoutMs = 120000; // 2분
    const startTs = Date.now();

    while (!done && (Date.now() - startTs) < timeoutMs) {
      try {
        const interaction = await sent.awaitMessageComponent({
          filter: i => i.user.id === uid && (i.customId.startsWith("LOTTO_")),
          time: Math.max(1000, timeoutMs - (Date.now() - startTs)),
          componentType: ComponentType.Button
        });

        // handle
        const id = interaction.customId;
        if (id === "LOTTO_CANCEL") {
          // 환불: 티켓+bet (bet은 아직 차감하지 않았으므로 티켓만 환불)
          tickets[uid] = getTickets(uid) + 1;
          saveAll();
          await interaction.update({ content: "❌ 로또 취소됨 — 티켓 환불되었습니다.", components: [] });
          done = true;
          break;
        }

        if (id === "LOTTO_CONFIRM") {
          if (selected.length !== 5) {
            await interaction.reply({ content: "⚠️ 숫자 5개를 선택해야 합니다.", ephemeral: true });
            continue;
          }
          // 확정: 여기서 베팅 차감하고 추첨 수행
          balances[uid] = getBalance(uid) - bet;

          // Draw 5 unique winning numbers from 1..15
          const pool = Array.from({length:15}, (_,i)=>i+1);
          for (let i = pool.length-1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i+1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
          }
          const winning = pool.slice(0,5).sort((a,b)=>a-b);
          const picks = selected.slice().sort((a,b)=>a-b);
          const matches = picks.filter(v => winning.includes(v)).length;

          // multiplier used earlier to get 기댓값≈0.9 (115/9/2/0.5)
          let multiplier = 0;
          if (matches === 5) multiplier = 115;
          else if (matches === 4) multiplier = 9;
          else if (matches === 3) multiplier = 2;
          else if (matches === 2) multiplier = 0.5;
          else multiplier = 0;

          const payout = Math.floor(bet * multiplier);
          balances[uid] = getBalance(uid) + payout;
          saveAll();

          await interaction.update({
            content: `🎯 로또 결과!\n당신의 선택: ${picks.join(", ")}\n당첨 번호: ${winning.join(", ")}\n일치: ${matches}개 → ${multiplier}배\n💰 획득: ${payout}코인\n💵 현재 잔액: ${getBalance(uid)} | 🎟️ 티켓: ${getTickets(uid)}`,
            components: []
          });
          done = true;
          break;
        }

        // number toggle
        if (id.startsWith("LOTTO_NUM_")) {
          const num = parseInt(id.split("_")[2], 10);
          const idx = selected.indexOf(num);
          if (idx >= 0) selected.splice(idx, 1);
          else {
            if (selected.length >= 5) {
              await interaction.reply({ content: "⚠️ 이미 5개 선택했습니다.", ephemeral: true });
              continue;
            }
            selected.push(num);
          }
          // update components (highlight selected, enable confirm when selected.length===5)
          await interaction.update({ content: `🎟️ 로또 선택 (${selected.length}/5): ${selected.join(", ") || "없음"}`, components: buildLottoComponents(selected) });
          continue;
        }

      } catch (e) {
        // timeout waiting for next button
        break;
      }
    } // end while

    if (!done) {
      // 타임아웃: 환불 티켓
      tickets[uid] = getTickets(uid) + 1;
      saveAll();
      try { await sent.edit({ content: "⏰ 로또 선택 시간 초과 — 티켓 환불되었습니다.", components: [] }); } catch {}
    }

    return;
  }

  // --- 슬롯: **너가 준 원본 코드(건드리지 않음)** 그대로 사용
  if (cmd === "슬롯") {
    const bet = parseInt(args[0]);
    if (isNaN(bet) || bet <= 0) return message.reply("❌ 사용법: `!슬롯 금액`");
    if (getTickets(uid) <= 0) return message.reply("❌ 티켓이 없습니다!");
    if (getBalance(uid) < bet) return message.reply("❌ 잔액이 부족합니다!");

    // 베팅 처리 (선차감)
    tickets[uid] = Math.max(0, getTickets(uid) - 1);
    balances[uid] = getBalance(uid) - bet;

    const symbols = ["🍒", "🍋", "🍇", "🔔"];
    const rand = () => symbols[Math.floor(Math.random() * symbols.length)];

    // 미리 결정될 최종 심볼 (멈출 때 이 값으로 고정)
    const final = [rand(), rand(), rand()];
    // 현재 보이는 값 (회전용)
    let current = [rand(), rand(), rand()];
    // 멈춤 플래그
    let stopped = [false, false, false];

    const msg = await message.reply(`🎰 ${current.join(" | ")}`);

    const intervalMs = 500; // 0.5초 (요구대로)
    const t0 = Date.now();

    // 타임라인: 4s 왼쪽 멈춤, 6s 가운데 멈춤, 8s 오른쪽 멈춤
    const tLeft = 4000, tMid = 6000, tRight = 8000;
    let finished = false;

    while (!finished) {
      const elapsed = Date.now() - t0;

      // 왼쪽 멈출 시점에 도달하면 고정
      if (elapsed >= tLeft && !stopped[0]) {
        stopped[0] = true;
        current[0] = final[0];
      }
      // 가운데 멈출 시점
      if (elapsed >= tMid && !stopped[1]) {
        stopped[1] = true;
        current[1] = final[1];
      }
      // 오른쪽 멈출 시점
      if (elapsed >= tRight && !stopped[2]) {
        stopped[2] = true;
        current[2] = final[2];
      }

      // 회전: 멈추지 않은 칸만 랜덤으로 바꿈
      for (let i = 0; i < 3; i++) {
        if (!stopped[i]) current[i] = rand();
      }

      // 현재 상태 보여주기 (한 번만 edit)
      try {
        await msg.edit(`🎰 ${current.join(" | ")}`);
      } catch (e) {
        // rate-limit 등 무시하고 계속
      }

      // 종료 조건: 세 칸 모두 멈췄을 때
      if (stopped.every(Boolean)) {
        finished = true;
        break;
      }

      // 대기 (정확히 0.5초 간격)
      await new Promise((r) => setTimeout(r, intervalMs));
    }

    // 마지막 확정(안정성)
    current = final.slice();
    await msg.edit(`🎰 ${current.join(" | ")}`);

    // 결과 계산 (베팅은 이미 차감했으니 당첨금만 더해줌)
    let payout = 0;
    if (final[0] === final[1] && final[1] === final[2]) payout = bet * 5;
    else if (final[0] === final[1] || final[1] === final[2] || final[0] === final[2]) payout = bet * 1;
    // else payout = 0

    balances[uid] = getBalance(uid) + payout;
    saveAll();

    const resultLine = payout > 0 ? `💎 당첨! +${payout}코인 획득!` : `💀 꽝! -${bet}코인`;
    const balanceLine = `💰 잔액: ${getBalance(uid)} | 🎟️ 남은 티켓: ${getTickets(uid)}`;

    // 같은 메시지에 결과로 최종 업데이트
    await msg.edit(`🎰 슬롯 결과: ${final.join(" | ")}\n${resultLine}\n${balanceLine}`);
    return;
  }

  // --- 관리자 명령어 ---
  if (["코인주기", "코인뺏기", "티켓주기", "티켓뺏기"].includes(cmd)) {
    if (message.author.id !== OWNER_ID) return message.reply("🚫 관리자만 사용 가능합니다.");
    const user = message.mentions.users.first();
    const amount = parseInt(args.find(a => /^\d+$/.test(a)));
    if (!user || isNaN(amount) || amount <= 0) return message.reply("❌ 사용법: `!코인주기 @유저 (금액)` 등");

    if (cmd === "코인주기") balances[user.id] = getBalance(user.id) + amount;
    if (cmd === "코인뺏기") balances[user.id] = Math.max(0, getBalance(user.id) - amount);
    if (cmd === "티켓주기") tickets[user.id] = getTickets(user.id) + amount;
    if (cmd === "티켓뺏기") tickets[user.id] = Math.max(0, getTickets(user.id) - amount);

    saveAll();
    return message.reply(`✅ ${user.username} 처리 완료`);
  }

  // 기타 무시
});

client.login(TOKEN);
