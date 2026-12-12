"""All Skillproof screens (content from docs/specs + previous design), built on skp_ui."""
from skp_ui import *

# ---------- attempt presets for the sidebar ----------
A_NONE = None
A_THEORY = [("current", None), ("pending", None), ("pending", None), ("pending", None)]
A_THEORY_RETRY = [("failed", "53"), ("pending", None), ("pending", None), ("pending", None)]
A_THEORY_DONE = [("done", "87"), ("current", None), ("pending", None), ("pending", None)]
A_CHALLENGE = [("done", "87"), ("current", "2/3"), ("pending", None), ("pending", None)]
A_CHALLENGE_END = [("done", "87"), ("current", "2/3"), ("pending", None), ("pending", None)]
A_ANALYSIS = [("done", "87"), ("done", None), ("current", None), ("pending", None)]
A_PAUSED = [("done", "87"), ("done", None), ("paused", None), ("pending", None)]
A_DEFENSE = [("done", "87"), ("done", "78"), ("current", None), ("pending", None)]
A_DEFENSE_Q = [("done", "87"), ("done", "78"), ("current", "3/6"), ("pending", None)]
A_DONE = [("done", "87"), ("done", "78"), ("done", "86"), ("done", "83")]
A_FAILED = [("done", "81"), ("done", "62"), ("done", "61"), ("failed", "65")]

REPO = "github.com/anaribeiro/skillproof-ai-engineer-7f3k"


# ======================================================================
# Theory
# ======================================================================
def _option(key, label, selected=False, dim=False):
    k = frame("Key", [text(key, 12.5, WHITE if selected else T2, style="Bold")], width=28, height=28, cornerRadius=7,
              fill=PURPLE if selected else CHIP, layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed")
    return row(f"Option {key}" + (" (selecionada)" if selected else ""), [
        k, text(label, 14, T1 if selected else ("#E4E4E7" if not dim else T2), sizingH="fill", textAutoResize="height", lineHeight=21),
    ], gap=14, padding=[13, 16, 13, 14], cornerRadius=11, fill=PURPLE_SOFT if selected else OPT,
        stroke=PURPLE if selected else CARD_BORDER, strokeWeight=1, sizingH="fill")


def _q_cell(n, answered, current, expired=()):
    if n in expired:
        p = dict(fill=RED_BG, stroke=RED_BORDER, strokeWeight=1); fg = RED
    elif n <= answered:
        p = dict(fill=GREEN_BG, stroke=GREEN_BORDER, strokeWeight=1); fg = GREEN
    elif n == current:
        p = dict(fill=PURPLE); fg = WHITE
    else:
        p = dict(stroke=CARD_BORDER, strokeWeight=1); fg = T2
    return frame(f"Q{n}", [text(str(n), 12.5, fg, style="Bold")], width=38, height=38, cornerRadius=8,
                 layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed", **p)


def _legend(label, color=None, outline=False):
    sw = frame("Swatch", width=8, height=8, cornerRadius=4, **({"stroke": T4, "strokeWeight": 1.5} if outline else {"fill": color}))
    return row(f"Legend/{label}", [sw, text(label, 11.5, T2)], gap=7)


def theory_screen(name, current=7, answered=6, timer="2:14", tags=(), question="", options=(), selected=None, banner=None,
                  expired=(), confirm_enabled=True):
    total = 15
    grid_w = 38 * 5 + 9 * 4
    legend_items = [_legend("Respondida", GREEN), _legend("Atual", PURPLE), _legend("Pendente", outline=True)]
    if expired:
        legend_items = [_legend("Respondida", GREEN), _legend("Expirada", RED), _legend("Atual", PURPLE)]
    panel = col("Questions panel", [
        title("Questões", 17),
        frame("Grid", [_q_cell(i, answered, current, expired) for i in range(1, total + 1)], layout="horizontal", wrap=True, gap=9,
              crossGap=9, width=grid_w, sizingH="fixed", sizingV="hug"),
        row("Legend", legend_items, gap=10, sizingH="fill"),
        divider(),
        wrap_text(f"{answered} respondidas · {total - answered} restantes. Cada questão tem 3 minutos e as respostas confirmadas não podem ser alteradas.",
                  12, T2, lineHeight=19),
        row("Saved notice", [icon("info", LILAC, 16, 14),
                             wrap_text("O tempo é contado no servidor. Se a conexão cair, você volta para esta mesma questão.", 11.5, INFO_TX, lineHeight=17)],
            gap=10, padding=12, cornerRadius=10, fill=INFO_BG, crossAlign="min", sizingH="fill"),
    ], gap=18, width=grid_w + 48, padding=24, cornerRadius=16, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, sizingH="fixed")

    qcard = card("Question card", [
        row("Tags", [tag(t, fg, bg) for t, fg, bg in tags], gap=8),
        text(question, 19, T1, lineHeight=30, sizingH="fill", textAutoResize="height", name="Enunciado"),
        col("Options", [_option(k, l, k == selected) for k, l in options], gap=10, sizingH="fill"),
        row("Actions", [
            row("Notice", [icon("lock", T3, 16, 13),
                           wrap_text("Depois de confirmar não é possível voltar. Se o tempo acabar, a questão conta como errada.", 12, T3, lineHeight=18)],
                gap=8, sizingH="fill"),
            button("Confirmar resposta", "primary" if confirm_enabled else "disabled", icon_right="arrow"),
        ], gap=24, sizingH="fill", padding=[8, 0, 0, 0]),
    ], gap=22, padding=28)

    content = []
    if banner:
        content.append(banner)
    content += [
        page_header("AI Engineer · Avaliação teórica", f"Questão {current} de {total}", timer_chip(timer, "Tempo nesta questão")),
        progress_bar(current / total, CONTENT_W, PURPLE),
        row("Body", [qcard, panel], gap=20, crossAlign="min", sizingH="fill"),
    ]
    return app_screen(name, content, attempt=A_THEORY)


RAG_Q = ("Seu pipeline de RAG responde bem a perguntas frequentes, mas inventa uma política de reembolso quando a pergunta não está "
         "nos documentos. Qual mudança ataca a causa do problema?")
RAG_OPTS = [("A", "Aumentar a temperatura do modelo para gerar respostas mais variadas"),
            ("B", "Exigir citação de um trecho recuperado e recusar quando a similaridade ficar abaixo do limiar"),
            ("C", "Trocar o modelo de embeddings por um com mais dimensões"),
            ("D", "Adicionar ao prompt a instrução “não invente respostas”")]
TAGS_RAG = [("RAG", LILAC_SOFT, PURPLE_TAG), ("Nível intermediário", T2, CHIP), ("Questão de cenário", LILAC, CHIP)]


def s_theory():
    return theory_screen("04 Teoria / Questão", tags=TAGS_RAG, question=RAG_Q, options=RAG_OPTS, selected="B")


def s_theory_expired():
    banner = notice("amber", "timer", "O tempo da questão 7 acabou. Ela foi registrada como errada.",
                    "A questão 8 começou agora, com 3 minutos.")
    return theory_screen("Estados / Teoria, questão expirada", current=8, answered=7, timer="3:00", expired=(7,),
                         tags=[("Avaliação", LILAC_SOFT, PURPLE_TAG), ("Nível intermediário", T2, CHIP), ("Questão de cenário", LILAC, CHIP)],
                         question="Seu eval de RAG mede só a taxa de respostas. Que métrica você adicionaria para detectar respostas sem base nos documentos?",
                         options=[("A", "Latência média por pergunta"), ("B", "Fidelidade: fração de afirmações sustentadas pelos trechos citados"),
                                  ("C", "Número de tokens da resposta"), ("D", "Taxa de cache hit do índice vetorial")],
                         banner=banner, confirm_enabled=False)


def _result_hero(score, ring_color, pill_node, heading_parts, body, buttons, size=40):
    return card("Hero", [row("Hero row", [
        score_ring(score, 168, ring_color),
        col("Text", [pill_node, title_rich(heading_parts, size), wrap_text(body, 14, T2), row("Actions", buttons, gap=10)],
            gap=14, sizingH="fill"),
    ], gap=40, sizingH="fill")], padding=[32, 36, 32, 36])


def s_theory_retry():
    hero = _result_hero(53, AMBER, pill("Abaixo do mínimo", "amber", "alert"),
                        [("Você fez", T1), ("53", AMBER), ("na teoria. O mínimo é 60.", T1)],
                        "Foram 8 de 15 questões corretas. Você tem mais uma tentativa nesta etapa, com um novo sorteio de 15 questões. "
                        "Se a nota ficar abaixo de 60 de novo, a tentativa termina e começa uma espera de 3 dias.",
                        [button("Refazer a teoria", icon_right="refresh"), button("Voltar ao painel", "secondary")])
    stats = stretch("Stats", [
        card("S1", [text("Questões corretas", 12.5, T2), title("8 de 15", 26)], gap=8),
        card("S2", [text("Tentativas nesta etapa", 12.5, T2), title("1 de 2", 26)], gap=8),
        card("S3", [text("Nota mínima", 12.5, T2), title("60", 26)], gap=8),
    ], gap=20, sizingH="fill")
    info = notice("info", "info", "As questões e o gabarito não são mostrados.",
                  "Assim o banco de questões continua valendo para a próxima tentativa. Na verificação pública, só a nota da teoria aparece.")
    return app_screen("Estados / Teoria, refazer", [page_header("AI Engineer · Avaliação teórica", "Resultado da teoria"), hero, stats, info],
                      attempt=A_THEORY_RETRY)


def s_theory_passed():
    hero = _result_hero(87, GREEN, pill("Teoria concluída", "green", "check"),
                        [("13 de 15", GREEN), ("questões corretas.", T1)],
                        "Próxima etapa: o code challenge. Ele acontece num repositório público na sua conta do GitHub, em 3 etapas e com 1 hora no total.",
                        [button("Ir para o code challenge", icon_right="arrow")])
    gh = card("GitHub", [row("GH row", [
        frame("Badge", [icon("branch", GREEN, 18, 16, 1.8)], width=40, height=40, cornerRadius=10, fill=GREEN_BG, stroke=GREEN_BORDER,
              strokeWeight=1, layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
        col("T", [text("GitHub conectado como", 12.5, T2), mono("anaribeiro", 14, T1)], gap=2, sizingH="fill"),
        pill("Pronto para o desafio", "green", "check"),
    ], gap=14, sizingH="fill")], padding=20)
    nxt = card("Next", [title("O que vem a seguir", 17),
                        check_item("pending", "Aceitar o termo de publicidade do repositório e das evidências"),
                        check_item("pending", "Criar o repositório a partir do template da trilha"),
                        check_item("pending", "Resolver as 3 etapas em até 1 hora")], gap=14)
    return app_screen("Estados / Teoria, aprovada", [page_header("AI Engineer · Avaliação teórica", "Resultado da teoria"), hero,
                                                    stretch("Bottom", [gh, nxt], gap=20)], attempt=A_THEORY_DONE)


# ======================================================================
# Code challenge
# ======================================================================
def _step_card(n, name_, status, tone, meta=None, active=False):
    fg, bg, border = TONES[tone]
    kids = [row("Top", [text(f"Etapa {n}", 12, T3, style="Bold", letterSpacing="4%", textCase="upper"), spacer(), pill(status, tone)], sizingH="fill"),
            text(name_, 15, T1, style="Bold")]
    if meta:
        kids.append(mono(meta, 12, T2))
    return col(f"Step {n}", kids, gap=8, padding=18, cornerRadius=14, fill=PURPLE_SOFT if active else CARD,
               stroke=PURPLE if active else CARD_BORDER, strokeWeight=1, sizingH="fill")


def _repo_bar():
    return card("Repo", [row("Repo row", [
        icon("branch", T2, 18, 16),
        mono(REPO, 13, T1),
        tag("Variante 7f3k", LILAC_SOFT, PURPLE_TAG),
        spacer(),
        button("Abrir no GitHub", "secondary", icon_right="external", size="sm"),
    ], gap=12, sizingH="fill")], padding=[14, 20, 14, 20])


def _test_row(ok, name_):
    return row(f"Test/{name_}", [icon("check" if ok else "x", GREEN if ok else RED, 16, 12, 2.4), mono(name_, 12.5, T1 if ok else "#FCA5A5"),
                                 spacer(), text("passou" if ok else "falhou", 12, GREEN if ok else RED)], gap=10, padding=[9, 14, 9, 14],
               cornerRadius=8, fill=OPT, sizingH="fill")


def challenge_screen(name, step2_status, step2_tone, main_card, attempt=A_CHALLENGE, height=1000, side_extra=None, step2_meta="4/7 testes · e81b04d"):
    steps = stretch("Steps", [
        _step_card(1, "Busca nos documentos", "Concluída", "green", "6/6 testes · a3f9c21"),
        _step_card(2, "Resposta com citações", step2_status, step2_tone, step2_meta, active=True),
        _step_card(3, "Recusa e nova tentativa", "Bloqueada", "neutral", "libera após a etapa 2"),
    ], gap=16, sizingH="fill")
    side = col("Side", [
        card("Allowed", [title("Arquivos que você pode alterar", 15),
                         col("Files", [chip_mono("src/answer.py"), chip_mono("src/schema.py"), chip_mono("tests/test_mine_*.py")], gap=8),
                         wrap_text("Um envio que altere qualquer outro arquivo é recusado e não gasta tentativa.", 12, T3, lineHeight=18)], gap=14),
        card("Push", [title("Último push", 15),
                      row("Sha", [mono("e81b04d", 14, T1), spacer(), text("14:41:07", 12.5, T2, features={"tnum": True})], sizingH="fill"),
                      wrap_text("Horário registrado pelo servidor do Skillproof quando o webhook chegou.", 12, T3, lineHeight=18)], gap=12),
    ] + (side_extra or []) + [
        col("Actions", [button("Enviar etapa 2", fill_width=True, icon_right="send"), button("Finalizar desafio", "secondary", fill_width=True)], gap=10,
            sizingH="fill"),
    ], gap=16, width=300, sizingH="fixed")
    content = [
        page_header("AI Engineer · Code challenge", "Etapa 2 de 3", timer_chip("38:12", "Tempo restante")),
        _repo_bar(), steps,
        row("Body", [main_card, side], gap=20, crossAlign="min", sizingH="fill"),
    ]
    return app_screen(name, content, attempt=attempt, height=height, gap=20)


def s_challenge():
    tests = [(True, "test_cites_existing_chunk"), (True, "test_schema_valid"), (True, "test_answer_language"), (True, "test_no_uncited_claims"),
             (False, "test_multi_chunk_citation"), (False, "test_seed_fields"), (False, "test_max_tokens")]
    main = card("Step detail", [
        row("H", [title("Resposta com citações", 20), spacer(), pill("Em andamento", "purple")], sizingH="fill"),
        wrap_text("Gere a resposta a partir dos trechos recuperados. Cada afirmação precisa citar o id de um trecho, e a saída precisa validar "
                  "contra o schema da sua variante.", 14, T2),
        divider(),
        row("Tests head", [text("Testes do push e81b04d", 13, T1, style="Bold"), spacer(), text("4 de 7 passando", 12.5, AMBER, style="Bold")], sizingH="fill"),
        progress_bar(4 / 7, 760, AMBER),
        col("Tests", [_test_row(o, n) for o, n in tests], gap=6, sizingH="fill"),
        row("Hint", [icon("info", T3, 16, 13), wrap_text("Para avançar, todos os testes da etapa precisam passar.", 12, T3, lineHeight=18)], gap=8, sizingH="fill"),
    ], gap=16)
    return challenge_screen("05 Code challenge / Etapa 2", "Em andamento", "purple", main)


def s_challenge_refused():
    main = card("Step detail", [
        row("H", [title("Resposta com citações", 20), spacer(), pill("Envio recusado", "red", "x")], sizingH="fill"),
        notice("red", "x", "Envio recusado: 2 arquivos fora do escopo da etapa 2",
               "A etapa só avança quando o commit altera apenas os arquivos permitidos. Reverta os arquivos abaixo, faça push e envie de novo. "
               "O tempo continua correndo e este envio não gasta tentativa."),
        text("Arquivos fora do escopo", 13, T1, style="Bold"),
        col("Files", [row("F1", [icon("file", RED, 16, 13), mono(".github/workflows/grade.yml", 12.5, "#FCA5A5")], gap=10, padding=[9, 14, 9, 14],
                          cornerRadius=8, fill=OPT, sizingH="fill"),
                      row("F2", [icon("file", RED, 16, 13), mono("tests/test_step2_citations.py", 12.5, "#FCA5A5")], gap=10, padding=[9, 14, 9, 14],
                          cornerRadius=8, fill=OPT, sizingH="fill")], gap=6, sizingH="fill"),
        text("Para desfazer", 13, T1, style="Bold"),
        code_block(["git checkout a3f9c21 -- .github tests/test_step2_citations.py", "git commit -m \"reverte arquivos fora do escopo\"", "git push"]),
        wrap_text("Depois de reverter, o pipeline roda de novo no próximo push.", 12, T3, lineHeight=18),
    ], gap=14)
    return challenge_screen("06 Code challenge / Envio recusado", "Recusada", "red", main)


def s_challenge_pipeline():
    main = card("Step detail", [
        row("H", [title("Resposta com citações", 20), spacer(), pill("Aguardando pipeline", "amber", "clock")], sizingH="fill"),
        row("Running", [check_item("running", "GitHub Actions rodando os testes da etapa 2", "1 min 12 s")], sizingH="fill", padding=16,
            cornerRadius=12, fill=OPT),
        wrap_text("Push e81b04d recebido às 14:41:07. O GitHub Actions está rodando os testes da etapa 2. Costuma levar de 1 a 3 minutos.", 14, T2),
        notice("neutral", "info", "Se o pipeline não começar em 10 minutos",
               "Esta etapa mostra “Pipeline não encontrado para este commit” e continua em andamento. Um novo push dispara o pipeline de novo."),
        row("Hint", [icon("lock", T3, 16, 13), wrap_text("O envio fica disponível quando o pipeline terminar.", 12, T3, lineHeight=18)], gap=8, sizingH="fill"),
    ], gap=16)
    return challenge_screen("Estados / Desafio, aguardando pipeline", "Aguardando pipeline", "amber", main, height=1000, step2_meta="push e81b04d · 14:41:07")


def _rule(n, head, sub):
    return row(f"Rule {n}", [
        frame("N", [text(str(n), 12.5, LILAC_SOFT, style="Bold")], width=28, height=28, cornerRadius=8, fill=PURPLE_TAG,
              layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
        col("T", [text(head, 14, T1, style="Bold", sizingH="fill", textAutoResize="height", lineHeight=21), wrap_text(sub, 12.5, T2, lineHeight=19)],
            gap=2, sizingH="fill"),
    ], gap=14, crossAlign="min", sizingH="fill")


def s_challenge_terms():
    rules = card("Rules", [
        title("Antes de começar o code challenge", 22),
        wrap_text("Leia com atenção. Estas regras valem para a nota e para o que aparece no certificado.", 13.5, T2),
        divider(),
        _rule(1, "O prazo de 1 hora começa quando o repositório fica pronto.", "Não dá para pausar."),
        _rule(2, "O repositório é público, na sua conta.", "anaribeiro/skillproof-ai-engineer-7f3k, criado a partir do template."),
        _rule(3, "São 3 etapas. Para avançar, 100% dos testes da etapa precisam passar.", "Os testes rodam no GitHub Actions a cada push."),
        _rule(4, "Altere só os arquivos permitidos de cada etapa.", "Um envio com outro arquivo alterado é recusado."),
        _rule(5, "Você pode usar IA para programar.", "Na defesa técnica, a IA pergunta por que o código é assim."),
    ], gap=16, padding=28)
    consent = card("Consent", [
        row("Check", [frame("Box", [icon("check", WHITE, 14, 11, 2.6)], width=20, height=20, cornerRadius=6, fill=PURPLE, layout="horizontal",
                            mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
                      wrap_text("Entendo que o repositório e as evidências da avaliação serão públicos.", 13.5, T1, lineHeight=20)],
            gap=12, crossAlign="min", sizingH="fill"),
        button("Iniciar desafio", fill_width=True, icon_right="arrow"),
        row("C", [icon("timer", T3, 16, 13), text("O cronômetro começa depois deste clique.", 12, T3)], gap=8),
        divider(),
        kv("Repositório", "anaribeiro/skillproof-ai-engineer-7f3k", MONO, 12.5),
        kv("Escopos do GitHub", "public_repo, admin:repo_hook", MONO, 12.5),
    ], gap=16, width=340, sizingH="fixed")
    return app_screen("Estados / Desafio, termo e início", [page_header("AI Engineer · Code challenge", "Termo e início"),
                                                           row("Body", [rules, consent], gap=20, crossAlign="min", sizingH="fill")],
                      attempt=A_THEORY_DONE)


def _progress_screen(name, crumb, heading, sub, items, attempt, extra=None, pill_node=None):
    kids = []
    if pill_node:
        kids.append(pill_node)
    kids += [title(heading, 26), wrap_text(sub, 14, T2), divider()] + [check_item(*it) for it in items] + (extra or [])
    c = col("Progress card", kids, gap=16, padding=32, cornerRadius=16, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=720, sizingH="fixed")
    return app_screen(name, [page_header(crumb, heading.split(".")[0] if False else _crumb_title(crumb)),
                             row("Center", [c], mainAlign="center", sizingH="fill", padding=[24, 0, 0, 0])], attempt=attempt)


def _crumb_title(crumb):
    return crumb.split("·")[-1].strip()


def s_creating_repo():
    return _progress_screen("Estados / Desafio, criando repositório", "AI Engineer · Code challenge", "Preparando seu repositório",
                            "O prazo de 1 hora começa quando os três passos terminarem.",
                            [("done", "Repositório criado a partir do template"), ("done", "Configuração da sua variante gravada"),
                             ("running", "Criando o webhook de push")], A_THEORY_DONE,
                            extra=[divider(), row("Repo", [icon("branch", T2, 16, 14), mono(REPO, 12.5, T2)], gap=10)])


def s_repo_error():
    return _progress_screen("Estados / Desafio, erro ao criar repositório", "AI Engineer · Code challenge", "Preparando seu repositório",
                            "O prazo de 1 hora não começou.",
                            [("failed", "Repositório criado a partir do template"), ("pending", "Configuração da sua variante gravada"),
                             ("pending", "Criando o webhook de push")], A_THEORY_DONE,
                            extra=[notice("red", "x", "Não foi possível criar o repositório",
                                          "O GitHub respondeu que já existe um repositório chamado skillproof-ai-engineer-7f3k na sua conta. "
                                          "Renomeie ou apague esse repositório e tente de novo."),
                                   row("Actions", [button("Tentar de novo", icon_left="refresh"), button("Reconectar GitHub", "secondary", icon_left="branch")], gap=10)])


def s_challenge_closed():
    grid = row("KV", crossAlign="min", children=[kv("Etapas concluídas", "2 de 3", value_size=18), kv("Pontos de testes", "40 de 60", value_size=18),
                      kv("Commit final", "8d24f31", MONO, 16), kv("Último push no prazo", "15:19:42", value_size=18)], gap=40, sizingH="fill",
              padding=20, cornerRadius=12, fill=OPT)
    c = col("Card", [pill("Tempo esgotado", "amber", "timer"), title("Seu code challenge foi encerrado.", 26), grid,
                     notice("neutral", "info", "Um push chegou depois do prazo",
                            "Um push recebido às 15:58:03, depois do prazo, foi registrado e não entra na avaliação. A revisão de código pela IA "
                            "avalia o commit final, mesmo com a etapa 3 incompleta."),
                     row("A", [button("Acompanhar a análise", icon_right="arrow")])],
            gap=18, padding=32, cornerRadius=16, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=760, sizingH="fixed")
    return app_screen("Estados / Desafio encerrado", [page_header("AI Engineer · Code challenge", "Desafio encerrado"),
                                                     row("Center", [c], mainAlign="center", sizingH="fill", padding=[24, 0, 0, 0])],
                      attempt=A_CHALLENGE_END)


def s_analyzing():
    return _progress_screen("Estados / Analisando código", "AI Engineer · Análise do código", "Analisando seu código",
                            "Leva poucos minutos. Você pode sair desta página: a análise continua e a defesa fica liberada quando terminar.",
                            [("done", "Arquivos do commit a3f9c21 coletados"), ("done", "Resultado dos testes registrado: 3 de 3 etapas"),
                             ("running", "Revisão de código pela IA", "em andamento"), ("pending", "Preparando as perguntas da defesa")], A_ANALYSIS)


def s_paused():
    return _progress_screen("Estados / Tentativa pausada", "AI Engineer · Análise do código", "Sua avaliação está pausada",
                            "Por um problema técnico. Nenhuma nota foi perdida e os prazos não correm enquanto a tentativa está pausada.",
                            [("done", "Arquivos do commit 8d24f31 coletados"), ("done", "Resultado dos testes registrado: 2 de 3 etapas"),
                             ("failed", "Revisão de código pela IA", "3 tentativas"), ("pending", "Preparando as perguntas da defesa")], A_PAUSED,
                            extra=[notice("info", "pause", "A equipe do Skillproof foi avisada",
                                          "A revisão de código pela IA não respondeu depois de 3 tentativas. A avaliação é retomada de onde parou.")],
                            pill_node=pill("Pausada", "amber", "pause"))


# ======================================================================
# Defense
# ======================================================================
def _ai_avatar():
    return frame("AI", [icon("shield", WHITE, 18, 15, 1.8)], width=32, height=32, cornerRadius=9, fill=PURPLE, layout="horizontal",
                 mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed")


def _ai_msg(tag_node, body_nodes):
    return row("AI message", [_ai_avatar(), col("Bubble col", [text("Entrevistador IA", 12, T3),
                                                                col("Bubble", [tag_node] + body_nodes, gap=12, padding=18, cornerRadius=14, fill=OPT,
                                                                    stroke=CARD_BORDER, strokeWeight=1, sizingH="fill")], gap=6, sizingH="fill")],
               gap=12, crossAlign="min", sizingH="fill", padding=[0, 40, 0, 0])


def _me_msg(body):
    return row("My message", [col("Bubble col", [row("Who", [spacer(), text("Ana", 12, T3)], sizingH="fill"),
                                                 col("Bubble", [wrap_text(body, 14, T1, lineHeight=22)], padding=18, cornerRadius=14, fill="#221C38",
                                                     stroke="#3B2F66", strokeWeight=1, sizingH="fill")], gap=6, sizingH="fill"),
                              avatar("AR", 32)], gap=12, crossAlign="min", sizingH="fill", padding=[0, 0, 0, 80])


def s_defense():
    chat = col("Chat", [
        _ai_msg(pill("Pergunta 2", "neutral"), [wrap_text("Por que você separou a validação do schema da geração da resposta?", 14.5, T1, lineHeight=23)]),
        _me_msg("Para poder tentar de novo só a geração quando o JSON vem inválido, sem refazer a busca."),
        _ai_msg(pill("Baseada no seu código", "purple", "sparkle"), [
            wrap_text("Seu retriever descarta trechos com score abaixo de 0,72. O que acontece com perguntas muito curtas, como “reembolso?”, "
                      "e como você calibraria esse valor?", 14.5, T1, lineHeight=23),
            row("File", [icon("file", T3, 14, 11), mono("src/retriever.py", 12, T2), text("linhas 40-43", 12, T3)], gap=8),
            code_block(["def retrieve(query: str, k: int = 4) -> list[Chunk]:", "    vec = embed(query)", "    hits = index.search(vec, k=k)",
                        "    return [h for h in hits if h.score >= 0.72]"], start=40, highlight={43}),
        ]),
        row("Waiting", [frame("Dot", width=6, height=6, cornerRadius=3, fill=LILAC), text("Aguardando sua resposta", 12.5, T3)], gap=8,
            padding=[0, 0, 0, 44]),
    ], gap=20, padding=24, sizingH="fill")
    composer = col("Composer", [
        row("Head", [text("Sua resposta", 12.5, T2), spacer(), timer_chip("3:12", "Tempo para responder")], sizingH="fill"),
        row("Input row", [
            col("Input", [wrap_text("Com pergunta curta o embedding carrega pouco sinal, então os scores caem e o limiar fixo pode descartar tudo|",
                                    14, T1, lineHeight=22)], padding=16, cornerRadius=12, fill="#121117", stroke=PURPLE, strokeWeight=1, sizingH="fill",
                height=92, sizingV="fixed"),
            frame("Send", [icon("send", WHITE, 20, 17, 1.8)], width=48, height=48, cornerRadius=12, fill=PURPLE, layout="horizontal",
                  mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
        ], gap=12, crossAlign="max", sizingH="fill"),
        row("Paste", [icon("lock", T3, 14, 11), text("Colar está desativado nesta etapa.", 12, T3)], gap=8),
    ], gap=12, padding=[18, 24, 20, 24], sizingH="fill", stroke=LINE, strokeWeight=1, strokeSides=[1, 0, 0, 0])
    chat_card = col("Chat card", [chat, composer], gap=0, cornerRadius=16, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, sizingH="fill")

    def crit(label, pct):
        return row(f"C/{label}", [text(label, 12.5, T2, sizingH="fill"), text(pct, 12.5, T1, style="Bold")], sizingH="fill")

    side = col("Side", [
        card("Progress", [title("Pergunta 3 de 6", 17), progress_bar(3 / 6, 252, PURPLE), wrap_text("4 minutos por resposta, contados no servidor.", 12, T3, lineHeight=18)],
             gap=12),
        card("Rubric", [section_label("Como a defesa é avaliada"), crit("Compreensão do próprio código", "25%"), crit("Justificativa das decisões", "25%"),
                        crit("Domínio dos conceitos", "20%"), crit("Identificar problemas", "15%"), crit("Propor melhorias", "15%"), divider(),
                        wrap_text("O conteúdo técnico conta. Tamanho da resposta, fluência e erros de digitação não.", 12, T3, lineHeight=18)], gap=12),
        card("Context", [section_label("Contexto usado pela IA"),
                         frame("Chips", [chip_mono("src/retriever.py"), chip_mono("commit a3f9c21"), chip_mono("Testes: 3/3"), chip_mono("Teoria: 87")],
                               layout="horizontal", wrap=True, gap=8, crossGap=8, sizingH="fill")], gap=12),
    ], gap=16, width=300, sizingH="fixed")
    content = [page_header("AI Engineer · Defesa técnica", "Defesa técnica", pill("Perguntas geradas do seu código", "purple", "sparkle")),
               progress_bar(3 / 6, CONTENT_W, PURPLE),
               row("Body", [chat_card, side], gap=20, crossAlign="min", sizingH="fill")]
    return app_screen("07 Defesa técnica", content, attempt=A_DEFENSE_Q, height=1100, gap=20)


def s_defense_ready():
    def li(s):
        return row("Li", [icon("check", LILAC, 16, 12, 2.2), wrap_text(s, 13.5, T1, lineHeight=20)], gap=10, crossAlign="min", sizingH="fill")
    left = card("Intro", [
        pill("Code challenge aprovado com 78", "green", "check"),
        title("Uma IA leu o seu código. Agora ela quer entender suas decisões.", 26, sizingH="fill", textAutoResize="height", lineHeight=34),
        wrap_text("Ela vai perguntar sobre decisões que você tomou e sobre o que mudaria. Você tem até 13 dez 2026, às 15:41, para começar.", 14, T2),
        divider(),
        li("6 perguntas sobre o código do commit a3f9c21, uma por vez"),
        li("4 minutos por resposta; o tempo não pausa se você sair da página"),
        li("Colar está desativado no campo de resposta"),
        li("Conta o conteúdo técnico. Tamanho, fluência e erros de digitação não"),
        li("Abaixo de 60, você tem mais uma tentativa com perguntas novas"),
        row("A", [button("Começar a defesa", icon_right="arrow")], padding=[6, 0, 0, 0]),
    ], gap=14, padding=32)
    right = col("Side", [
        card("Deadline", [section_label("Prazo para começar"), title("23 h 12 min", 32, AMBER, features={"tnum": True}),
                          progress_bar(0.97, 252, AMBER), wrap_text("Se a defesa não começar em 24 horas, ela conta como uma tentativa reprovada.", 12, T3,
                                                                    lineHeight=18)], gap=12),
        card("Scores", [section_label("Até aqui"), row("R1", [text("Teoria", 13, T2), spacer(), text("87", 13, T1, style="Bold")], sizingH="fill"),
                        row("R2", [text("Code challenge", 13, T2), spacer(), text("78", 13, T1, style="Bold")], sizingH="fill")], gap=12),
    ], gap=16, width=300, sizingH="fixed")
    return app_screen("Estados / Defesa liberada", [page_header("AI Engineer · Defesa técnica", "Defesa técnica"),
                                                   row("Body", [left, right], gap=20, crossAlign="min", sizingH="fill")], attempt=A_DEFENSE)


def s_defense_evaluating():
    return _progress_screen("Estados / Avaliando defesa", "AI Engineer · Defesa técnica", "Respostas enviadas",
                            "A IA está avaliando suas 6 respostas com a rubrica da defesa. O resultado final sai em seguida.",
                            [("done", "6 respostas registradas"), ("running", "Avaliação por critério", "em andamento"),
                             ("pending", "Nota final e emissão do certificado")], A_DEFENSE_Q)


# ======================================================================
# Result & certificate
# ======================================================================
def _metric(label, ic, weight, score, color=GREEN):
    return card(f"Metric/{label}", [
        row("H", [icon(ic, LILAC, 16, 14), text(label, 13, T2), spacer(), text(f"Peso {weight}", 11.5, T3)], gap=8, sizingH="fill"),
        title(str(score), 34, T1, features={"tnum": True}),
        progress_bar(score / 100, 316, color),
    ], gap=12, padding=20)


def _crit_bar(label, got, of, width=300):
    ratio = got / of
    color = GREEN if ratio >= 0.7 else AMBER if ratio >= 0.5 else RED
    return col(f"Crit/{label}", [row("H", [text(label, 13, T1), spacer(), text(f"{got} / {of}", 13, T1, style="Bold", features={"tnum": True})], sizingH="fill"),
                                 progress_bar(ratio, width, color)], gap=8, sizingH="fill")


def s_result_approved():
    hero = _result_hero(83, GREEN, pill("Aprovada", "green", "check"),
                        [("Você é", T1), ("AI Engineer", LILAC), ("certificada pelo Skillproof.", T1)],
                        "Nota final 83. O mínimo é 70, com todas as etapas a partir de 60. Seu certificado foi emitido e vale até 12 dez 2028.",
                        [button("Ver certificado", icon_left="award", icon_right="arrow"), button("Baixar PDF", "secondary", icon_left="download"),
                         button("Copiar link de verificação", "secondary", icon_left="link")], size=36)
    metrics = stretch("Metrics", [_metric("Avaliação teórica", "file", "20%", 87), _metric("Code challenge", "code", "40%", 78),
                              _metric("Defesa técnica", "message", "40%", 86)], gap=20, sizingH="fill")
    defense = card("Defense criteria", [title("Defesa técnica por critério", 17),
                                        _crit_bar("Compreensão do próprio código", 23, 25, 482), _crit_bar("Justificativa das decisões", 21, 25, 482),
                                        _crit_bar("Domínio dos conceitos", 17, 20, 482), _crit_bar("Identificar problemas", 13, 15, 482),
                                        _crit_bar("Propor melhorias", 12, 15, 482)], gap=14)
    code = card("Code criteria", [title("Code challenge", 17), _crit_bar("Testes das 3 etapas", 60, 60, 482),
                                  _crit_bar("Revisão de código pela IA", 18, 40, 482),
                                  row("Calc", [text("0,2 × 87 + 0,4 × 78 + 0,4 × 86 =", 12.5, T3, features={"tnum": True}), spacer(),
                                               text("83", 13, GREEN, style="Bold")], sizingH="fill", padding=[12, 14, 12, 14], cornerRadius=10, fill=OPT),
                                  wrap_text("A partir de agora, o repositório e as evidências ficam visíveis na página de verificação: SHA avaliado, "
                                            "testes, perguntas e respostas da defesa.", 12, T3, lineHeight=18)], gap=14)
    return app_screen("08 Resultado / Aprovado", [hero, metrics, row("Bottom", [defense, code], gap=20, crossAlign="min", sizingH="fill")],
                      active="Certificações", attempt=A_DONE, height=1000, gap=20)


def s_result_failed():
    hero = _result_hero(65, RED, pill("Não aprovada", "red", "x"),
                        [("Nota final", T1), ("65.", RED), ("O mínimo é 70.", T1)],
                        "Todas as etapas passaram de 60, mas a soma ponderada ficou abaixo de 70. Você pode começar uma nova tentativa a partir de "
                        "15 dez 2026, às 15:44, em qualquer trilha.",
                        [button("Ver notas por critério", icon_right="arrow"), button("Voltar ao painel", "secondary")], size=36)
    metrics = stretch("Metrics", [_metric("Avaliação teórica", "file", "20%", 81), _metric("Code challenge", "code", "40%", 62, AMBER),
                              _metric("Defesa técnica", "message", "40%", 61, AMBER)], gap=20, sizingH="fill")
    calc = card("Calc", [title("Como a nota final foi calculada", 17),
                         table(["Etapa", "Nota", "Peso", "Pontos"], [["Teoria", "81", "20%", "16,2"], ["Code challenge", "62", "40%", "24,8"],
                                                                     ["Defesa técnica", "61", "40%", "24,4"], ["Nota final", "", "", "65"]],
                               [None, 120, 120, 120])], gap=10)
    return app_screen("Estados / Resultado reprovado", [hero, metrics, calc], attempt=A_FAILED, gap=20)


def certificate_card(width=760, compact=False):
    s = 0.86 if compact else 1
    inner = col("Inner", [
        row("Top", [logo(16), spacer(), text("CERTIFICADO DE COMPETÊNCIA TÉCNICA", 10.5, T3, style="Bold", letterSpacing="10%")], sizingH="fill"),
        col("Body", [text("Certificamos que", 13, T2), title("Ana Ribeiro", round(48 * s)),
                     wrap_text("concluiu com aprovação a avaliação teórica, o code challenge em repositório público e a defesa técnica conduzida por IA, "
                               "e está certificada como", 13, T2, lineHeight=20),
                     title("AI Engineer", round(30 * s), LILAC)], gap=10, sizingH="fill"),
        row("Bottom", [
            row("KVs", [kv("Emissão", "12/12/2026", value_size=13), kv("Validade", "12/12/2028", value_size=13), kv("Nota", "83 / 100", value_size=13)],
                gap=28),
            spacer(),
            col("Id", [text("ID", 10.5, T3, style="Bold"), mono("SKP-7F3K-Q9DM", 12, T1)], gap=2, crossAlign="max"),
            qr(round(96 * s)),
        ], gap=16, crossAlign="max", sizingH="fill"),
    ], gap=26, padding=28, cornerRadius=14, stroke="#2F2A45", strokeWeight=1, fill="#131218", sizingH="fill")
    return col("Certificate", [inner], padding=12, cornerRadius=20, fill="#100F15", stroke="#4C3D99", strokeWeight=1, width=width, sizingH="fixed")


def s_certificate_app():
    actions = card("Actions", [
        title("Ações", 17),
        button("Baixar PDF", fill_width=True, icon_left="download"),
        button("Copiar link de verificação", "secondary", fill_width=True, icon_left="link"),
        button("Abrir página pública", "secondary", fill_width=True, icon_left="external"),
        button("LinkedIn · em breve", "disabled", fill_width=True),
        divider(),
        section_label("Assinatura digital"),
        kv("Algoritmo", "Ed25519"),
        divider(),
        kv("Hash do certificado (SHA-256)", "9c4e1a7b…4f19d2e6", MONO, 12.5),
        divider(),
        col("Status", [text("Status", 11.5, T3), row("V", [icon("check", GREEN, 16, 12, 2.4), text("Assinatura válida", 14, GREEN, style="Bold")], gap=6)],
            gap=4),
    ], gap=14, width=300, sizingH="fixed")
    head = col("Head", [title_rich([("Seu", T1), ("certificado", LILAC)], 32),
                        wrap_text("Compartilhe o link ou o QR code. Qualquer empresa confere a autenticidade sem precisar de conta.", 13.5, T2)],
               gap=8, sizingH="fill")
    return app_screen("Estados / Certificado no app", [head, row("Body", [certificate_card(808), actions], gap=20, crossAlign="min", sizingH="fill")],
                      active="Meus certificados", attempt=A_DONE)


def s_certificate_pdf():
    s = {"type": "frame", "name": "09 Certificado PDF", "width": 1123, "height": 794,
         "props": {"fill": "#0B0A0F", "layout": "vertical", "padding": 28, "clip": True, "sizingH": "fixed", "sizingV": "fixed"},
         "children": [col("Outer", [col("Inner", [
             row("Top", [logo(20), spacer(), text("CERTIFICADO DE COMPETÊNCIA TÉCNICA", 11, T3, style="Bold", letterSpacing="12%")], sizingH="fill"),
             frame("vtop", sizingH="fill", sizingV="fill"),
             col("Body", [text("Certificamos que", 15, T2), title("Ana Ribeiro", 64),
                          text("concluiu com aprovação a certificação do Skillproof: avaliação teórica, code challenge em repositório público\n"
                               "e defesa técnica conduzida por IA sobre o próprio código. Está certificada como", 14, T2, lineHeight=22),
                          title("AI Engineer", 40, LILAC)], gap=14, sizingH="fill"),
             spacer("vflex"),
             row("Bottom", [
                 row("KVs", [kv("Emitido em", "12 dez 2026", value_size=15), kv("Válido até", "12 dez 2028", value_size=15),
                             kv("Nota final", "83 / 100", value_size=15), kv("Commit avaliado", "a3f9c21", MONO, 15)], gap=36),
                 spacer(),
                 col("Verify", [text("Confira em skillproof.dev/verify", 11.5, T3), mono("SKP-7F3K-Q9DM", 15, T1)], gap=4, crossAlign="max"),
                 qr(124, 3),
             ], gap=20, crossAlign="max", sizingH="fill"),
             divider(),
             row("Sig", [icon("key", LILAC, 16, 14), text("Assinatura digital Ed25519", 11.5, T2, style="Bold"),
                         mono("sha256 9c4e 1a7b 22f0 b81d 5e33 07ac 4f19 d2e6", 11, T3)], gap=10),
         ], gap=22, padding=40, cornerRadius=16, stroke="#2F2A45", strokeWeight=1, fill="#131218", sizingH="fill", sizingV="fill")],
             padding=14, cornerRadius=22, fill="#100F15", stroke="#4C3D99", strokeWeight=1.5, sizingH="fill", sizingV="fill")]}
    s["children"][0]["children"][0]["children"][3]["props"].update(sizingV="fill", sizingH="fill")
    return s


# ======================================================================
# Dashboard
# ======================================================================
def s_dash_progress():
    hero = card("Hero", [
        row("H", [pill("Em andamento", "purple", "clock"), spacer(), text("Iniciada em 12 dez 2026, às 13:58", 12.5, T3)], sizingH="fill"),
        title_rich([("Olá, Ana. Sua certificação", T1), ("AI Engineer", LILAC), ("está na etapa 2 de 3 do code challenge.", T1)], 32),
        row("Current", [
            frame("Badge", [icon("code", LILAC, 20, 18, 1.8)], width=44, height=44, cornerRadius=12, fill=PURPLE_TAG, layout="horizontal",
                  mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
            col("T", [text("Code challenge · Etapa 2: resposta com citações", 14, T1, style="Bold"),
                      text("4 de 7 testes passando no último push.", 12.5, T2)], gap=3, sizingH="fill"),
            timer_chip("38:12", "Tempo restante"),
            button("Continuar code challenge", icon_right="arrow"),
        ], gap=16, padding=18, cornerRadius=14, fill=OPT, stroke=CARD_BORDER, strokeWeight=1, sizingH="fill"),
    ], gap=18, padding=28)
    stats = stretch("Stats", [
        card("S1", [row("H", [icon("file", LILAC, 16, 14), text("Avaliação teórica", 13, T2)], gap=8), title("87", 34), progress_bar(0.87, 316, GREEN)], gap=12, padding=20),
        card("S2", [row("H", [icon("refresh", LILAC, 16, 14), text("Tentativas nesta etapa", 13, T2)], gap=8), title("1 de 2", 34),
                    text("Reprovar duas vezes na mesma etapa abre uma espera de 3 dias.", 12, T3, sizingH="fill", textAutoResize="height", lineHeight=18)], gap=12,
             padding=20),
        card("S3", [row("H", [icon("branch", LILAC, 16, 14), text("Repositório", 13, T2)], gap=8), mono("anaribeiro/skillproof-ai-engineer-7f3k", 12.5, T1),
                    button("Abrir no GitHub", "secondary", icon_right="external", size="sm")], gap=12, padding=20),
    ], gap=20, sizingH="fill")
    return app_screen("Estados / Dashboard em andamento", [page_header(None, "Início"), hero, stats], active="Início", attempt=A_CHALLENGE)


def s_dash_cooldown():
    hero = card("Hero", [
        pill("Em espera", "amber", "clock"),
        title_rich([("Você pode começar uma nova tentativa em", T1), ("15 dez 2026, às 15:44.", AMBER)], 32),
        wrap_text("A defesa técnica ficou abaixo de 60 nas duas tentativas da etapa. Durante a espera, nenhuma trilha pode ser iniciada. Depois dela, "
                  "você pode escolher qualquer uma das três.", 14, T2),
        row("A", [button("Começar nova tentativa", "disabled", icon_left="lock"), button("Ver detalhes da tentativa", "secondary")], gap=10),
    ], gap=16, padding=28)
    last = card("Last", [title("Última tentativa · AI Engineer", 17),
                         stretch("Scores", [
                             _mini("Teoria", "87", GREEN), _mini("Code challenge", "72", GREEN), _mini("Defesa, 1ª tentativa", "48", RED),
                             _mini("Defesa, 2ª tentativa", "55", RED)], gap=16, sizingH="fill")], gap=16)
    return app_screen("Estados / Dashboard em carência", [page_header(None, "Início"), hero, last], active="Início", attempt=None)


def _mini(label, value, color):
    return col(f"Mini/{label}", [text(label, 12.5, T2), title(value, 28, color, features={"tnum": True})], gap=6, padding=18, cornerRadius=12,
               fill=OPT, stroke=CARD_BORDER, strokeWeight=1, sizingH="fill")


def s_dash_certified():
    hero = card("Hero", [row("Row", [
        col("T", [pill("Certificada", "green", "award"),
                  title_rich([("Você é", T1), ("AI Engineer", LILAC), ("certificada.", T1)], 34),
                  wrap_text("Certificado emitido em 12 dez 2026, válido até 12 dez 2028. A trilha está definitiva: não é possível certificar outra trilha "
                            "nesta conta.", 14, T2),
                  row("KV", crossAlign="min", children=[kv("Código", "SKP-7F3K-Q9DM", MONO, 13), kv("Nota final", "83", value_size=16),
                             kv("Link de verificação", "skillproof.dev/verify/SKP-7F3K-Q9DM", MONO, 13)], gap=36),
                  row("A", [button("Ver certificado", icon_left="award"), button("Copiar link de verificação", "secondary", icon_left="link")], gap=10)],
            gap=16, sizingH="fill"),
        score_ring(83, 168, GREEN),
    ], gap=40, sizingH="fill")], padding=32)
    metrics = stretch("Metrics", [_metric("Avaliação teórica", "file", "20%", 87), _metric("Code challenge", "code", "40%", 78),
                              _metric("Defesa técnica", "message", "40%", 86)], gap=20, sizingH="fill")
    return app_screen("Estados / Dashboard com certificado", [page_header(None, "Início"), hero, metrics], active="Início", attempt=A_DONE)


def s_choose_track():
    def track(name_, lang, body, selected=False):
        return col(f"Track/{name_}", [
            row("H", [frame("Badge", [icon({"AI Engineer": "sparkle", "Full Stack Engineer": "code", "Data Engineer": "grid"}[name_], LILAC, 20, 18, 1.8)],
                            width=44, height=44, cornerRadius=12, fill=PURPLE_TAG, layout="horizontal", mainAlign="center", crossAlign="center",
                            sizingH="fixed", sizingV="fixed"), spacer(),
                      (frame("Radio", [frame("Dot", width=8, height=8, cornerRadius=4, fill=WHITE)], width=20, height=20, cornerRadius=10, fill=PURPLE,
                             layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed") if selected else
                       frame("Radio", width=20, height=20, cornerRadius=10, stroke="#3F3E47", strokeWeight=1.5, sizingH="fixed", sizingV="fixed"))],
                sizingH="fill", crossAlign="min"),
            title(name_, 20), tag(lang, LILAC_SOFT, PURPLE_TAG), wrap_text(body, 13, T2, lineHeight=20),
        ], gap=12, padding=24, cornerRadius=16, fill=PURPLE_SOFT if selected else CARD, stroke=PURPLE if selected else CARD_BORDER, strokeWeight=1,
            sizingH="fill")
    tracks = stretch("Tracks", [
        track("AI Engineer", "Python", "Teoria sobre LLMs, RAG e avaliação. Desafio: assistente de suporte com citações e recusa.", True),
        track("Full Stack Engineer", "TypeScript", "Teoria sobre APIs, front-end e dados. Desafio: API de reservas com regra de conflito e tela."),
        track("Data Engineer", "Python e SQL", "Teoria sobre modelagem e qualidade de dados. Desafio: ETL de CSVs para DuckDB."),
    ], gap=20, sizingH="fill")
    gh = notice("amber", "alert", "GitHub não conectado",
                "Ele só é necessário no code challenge. Você pode conectar agora ou quando chegar lá.",
                children=[row("A", [button("Conectar GitHub", "secondary", icon_left="branch", size="sm")])])
    journey = card("Journey", [title("Como a certificação acontece", 17), stretch("Steps", [
        _jstep("1", "Teoria", "15 questões de cenário, 3 min cada"), _jstep("2", "Code challenge", "3 etapas no seu GitHub, 1 hora"),
        _jstep("3", "Defesa técnica", "6 perguntas da IA sobre o seu código"), _jstep("4", "Certificado", "Assinado e verificável")], gap=16, sizingH="fill")], gap=16)
    foot = row("Foot", [row("N", [icon("info", T3, 16, 13), wrap_text("Cada etapa permite uma nova tentativa. Reprovar duas vezes na mesma etapa abre uma espera de 3 dias.",
                                                                      12.5, T3, lineHeight=18)], gap=8, sizingH="fill"),
                        button("Começar pela teoria", icon_right="arrow")], gap=24, sizingH="fill")
    return app_screen("03 Escolha da trilha", [
        page_header(None, "Escolha a sua certificação"),
        wrap_text("Você pode trocar de trilha entre tentativas enquanto não tiver certificado. Depois da emissão, a trilha fica definitiva.", 14, T2),
        tracks, gh, journey, foot], active="Certificações", attempt=None, gap=18)


def _jstep(n, head, sub):
    return row(f"J{n}", [frame("N", [text(n, 12.5, LILAC_SOFT, style="Bold")], width=28, height=28, cornerRadius=8, fill=PURPLE_TAG, layout="horizontal",
                               mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
                         col("T", [text(head, 13.5, T1, style="Bold"), wrap_text(sub, 12, T3, lineHeight=17)], gap=2, sizingH="fill")], gap=12, sizingH="fill", crossAlign="min")


# ======================================================================
# Public: landing, signup, login, verification
# ======================================================================
def _field(label, value, state=None, helper=None, secret=False):
    border = {"error": RED_BORDER, "focus": PURPLE}.get(state, CARD_BORDER)
    kids = [text(label, 12.5, T2, style="Bold"),
            row("Input", [text(value, 14, T1 if value else T4)], padding=[0, 14, 0, 14], height=44, cornerRadius=10, fill="#121117", stroke=border,
                strokeWeight=1, sizingH="fill", sizingV="fixed")]
    if helper:
        kids.append(row("Helper", ([icon("alert", RED, 14, 12, 2)] if state == "error" else []) + [text(helper, 12, RED if state == "error" else T3)], gap=6))
    return col(f"Field/{label}", kids, gap=8, sizingH="fill")


def s_signup():
    form = col("Form", [
        title("Crie sua conta", 30),
        wrap_text("Depois você conecta o GitHub. Ele só é necessário a partir do code challenge.", 14, T2),
        _field("Nome", "Ana Ribeiro"),
        _field("E-mail", "ana.ribeiro@email.com", "error", "E-mail já cadastrado. Entre com a sua senha."),
        _field("Senha", "••••••••••", helper="Mínimo de 8 caracteres"),
        button("Criar conta", fill_width=True),
        row("Alt", [text("Já tem conta?", 13, T2), text("Entrar", 13, LILAC, style="Bold")], gap=6, mainAlign="center", sizingH="fill"),
    ], gap=18, padding=36, cornerRadius=18, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=460, sizingH="fixed")

    def point(ic, head, sub):
        return row("P", [frame("B", [icon(ic, LILAC, 18, 16, 1.8)], width=40, height=40, cornerRadius=10, fill=PURPLE_TAG, layout="horizontal",
                               mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
                         col("T", [text(head, 14, T1, style="Bold"), wrap_text(sub, 13, T2, lineHeight=19)], gap=3, sizingH="fill")], gap=14,
                   crossAlign="min", sizingH="fill")
    side = col("Side", [section_label("Antes de começar"),
                        point("user", "Seu nome vai no certificado.", "Use o nome que uma empresa vai reconhecer."),
                        point("branch", "O repositório do desafio é público.", "Ele fica na sua conta do GitHub e entra como evidência."),
                        point("award", "Uma trilha por pessoa.", "Depois da emissão, não é possível certificar outra trilha.")],
               gap=24, width=400, sizingH="fixed")
    return public_screen("02 Cadastro", [row("Split", [form, side], gap=96, crossAlign="center")], links=False,
                         right=[text("Já tem conta?", 13, T2), button("Entrar", "secondary", size="sm")], padding=[64, 48, 48, 48])


def s_login_blocked():
    form = col("Form", [
        title("Entrar", 30),
        notice("red", "lock", "Login bloqueado por 15 minutos",
               "Foram 5 senhas erradas seguidas neste e-mail. Tente de novo às 15:12 ou aguarde a recuperação de senha, que chega numa próxima versão."),
        _field("E-mail", "ana.ribeiro@email.com"),
        _field("Senha", ""),
        button("Entrar", "disabled", fill_width=True, icon_left="lock"),
        row("Alt", [text("Ainda não tem conta?", 13, T2), text("Criar conta", 13, LILAC, style="Bold")], gap=6, mainAlign="center", sizingH="fill"),
    ], gap=18, padding=36, cornerRadius=18, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=460, sizingH="fixed")
    return public_screen("Estados / Login bloqueado", [form], links=False, right=[text("Ainda não tem conta?", 13, T2), button("Criar conta", "secondary", size="sm")],
                         padding=[72, 48, 48, 48])


def s_landing():
    hero_left = col("Hero text", [
        pill("Certificação técnica com defesa por IA", "purple", "sparkle"),
        title_rich([("Um certificado que mostra", T1), ("o trabalho,", LILAC), ("não só a nota.", T1)], 60, line=0.08),
        wrap_text("Teoria, um desafio de código no seu GitHub e uma defesa técnica com IA sobre o que você escreveu. Quem confere o certificado vê "
                  "o commit, os testes e as respostas.", 17, T2, lineHeight=28),
        row("CTA", [button("Começar certificação", icon_right="arrow"), button("Verificar um certificado", "secondary", icon_left="qr")], gap=12),
        text("Full Stack Engineer, AI Engineer ou Data Engineer. Você escolhe uma trilha.", 13, T3),
    ], gap=24, sizingH="fill")
    evidence = col("Evidence card", [
        row("H", [pill("Certificado válido", "green", "check"), spacer(), mono("SKP-7F3K-Q9DM", 12, T2)], sizingH="fill"),
        col("Who", [title("Ana Ribeiro", 26), text("AI Engineer · emitido em 12 dez 2026 · nota final 83", 13, T2)], gap=4),
        divider(),
        section_label("Código avaliado"),
        row("Commit", [icon("branch", T2, 16, 14), mono("a3f9c21", 12.5, T1), mono("anaribeiro/skillproof-ai-engineer-7f3k", 12, T3)], gap=10),
        col("Tests", [_ev_step("Etapa 1 · Busca nos documentos", "6/6 testes"), _ev_step("Etapa 2 · Resposta com citações", "7/7 testes"),
                      _ev_step("Etapa 3 · Recusa e nova tentativa", "5/5 testes")], gap=6, sizingH="fill"),
        col("Q", [row("QH", [icon("message", LILAC, 16, 14), text("Pergunta 3 da defesa técnica", 12, LILAC, style="Bold")], gap=8),
                  wrap_text("“Seu retriever usa limiar fixo de 0,72. O que acontece com perguntas curtas, e como você calibraria esse valor?”", 13.5, T1,
                            lineHeight=21)], gap=8, padding=16, cornerRadius=12, fill=INFO_BG, sizingH="fill"),
    ], gap=14, padding=26, cornerRadius=18, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=500, sizingH="fixed")
    hero = row("Hero", [hero_left, evidence], gap=72, sizingH="fill", padding=[40, 0, 40, 0])

    def how(n, head, body):
        return card(f"How {n}", [frame("N", [title(n, 16, LILAC_SOFT)], width=36, height=36, cornerRadius=10, fill=PURPLE_TAG, layout="horizontal",
                                       mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
                                 title(head, 19), wrap_text(body, 13.5, T2, lineHeight=21)], gap=12)
    hows = col("How", [title("Como a avaliação acontece", 32), stretch("Cards", [
        how("1", "Teoria", "15 questões de cenário, 3 minutos cada. Sem voltar para a anterior."),
        how("2", "Code challenge", "Um repositório no seu GitHub, 3 etapas, 1 hora. Os testes rodam a cada push."),
        how("3", "Defesa técnica", "A IA lê o seu código e pergunta por que você fez assim. Seis perguntas, por texto."),
        how("4", "Certificado", "Assinado digitalmente, com QR code e página pública de evidências.")], gap=20, sizingH="fill", crossAlign="min")],
        gap=24, sizingH="fill")

    def trk(name_, lang, body, ic):
        return card(f"T/{name_}", [row("H", [frame("B", [icon(ic, LILAC, 20, 18, 1.8)], width=44, height=44, cornerRadius=12, fill=PURPLE_TAG,
                                                  layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
                                            spacer(), tag(lang, LILAC_SOFT, PURPLE_TAG)], sizingH="fill"),
                                   title(name_, 20), wrap_text(body, 13.5, T2, lineHeight=21)], gap=14)
    tracks = col("Tracks", [title("Três trilhas. Uma certificação por pessoa.", 32), stretch("Cards", [
        trk("AI Engineer", "Python", "RAG com citações, recusa quando não há evidência e saída validada por schema.", "sparkle"),
        trk("Full Stack Engineer", "TypeScript", "API de reservas com regra de conflito, paginação e a tela que consome a API.", "code"),
        trk("Data Engineer", "Python e SQL", "Pipeline de CSVs sujos para DuckDB com deduplicação e relatório de qualidade.", "grid")], gap=20, sizingH="fill",
        crossAlign="min")], gap=24, sizingH="fill")
    footer = row("Footer", [logo(16), spacer(), text("Projeto da equipe Megabrain para o Hackathon Borderless", 12.5, T3)], sizingH="fill",
                 padding=[24, 0, 0, 0], stroke=LINE, strokeWeight=1, strokeSides=[1, 0, 0, 0])
    return public_screen("01 Landing", [hero, hows, tracks, footer], height=1560, gap=64, padding=[48, 96, 40, 96],
                         right=[text("Entrar", 13.5, T1, style="Bold"), button("Criar conta", size="sm")], cross="min")


def _ev_step(label, meta):
    return row(f"Ev/{label}", [icon("check", GREEN, 16, 12, 2.4), text(label, 12.5, T1), spacer(), text(meta, 12, GREEN, style="Bold")], gap=10,
               padding=[9, 12, 9, 12], cornerRadius=8, fill=OPT, sizingH="fill")


VERIFY_RIGHT = [button("Conferir outro código", "secondary", icon_left="qr", size="sm")]


def _verify_head(status_pill, name_="Ana Ribeiro", role="AI Engineer", body=None, kvs=True, tone_border=CARD_BORDER, extra=None):
    kids = [status_pill, col("Who", [title(name_, 40), text(role, 16, LILAC, style="Bold")], gap=4)]
    if body:
        kids.append(wrap_text(body, 14, T2))
    if kvs:
        kids.append(row("KV", crossAlign="min", children=[kv("Nota final", "83 de 100", value_size=16), kv("Emitido em", "12 dez 2026", value_size=16),
                               kv("Válido até", "12 dez 2028", value_size=16), kv("Código", "SKP-7F3K-Q9DM", MONO, 14)], gap=44, sizingH="fill",
                        padding=20, cornerRadius=12, fill=OPT))
    if extra:
        kids += extra
    return col("Status card", kids, gap=18, padding=32, cornerRadius=18, fill=CARD, stroke=tone_border, strokeWeight=1, sizingH="fill")


def _verify_state(name, pill_node, body, extra=None, kvs=True, border=CARD_BORDER, name_="Ana Ribeiro", role="AI Engineer"):
    head = _verify_head(pill_node, name_, role, body, kvs, border, extra)
    return public_screen(name, [col("W", [head], width=880, sizingH="fixed")], links=False, right=VERIFY_RIGHT, padding=[56, 48, 48, 48])


def s_verify_revoked():
    return _verify_state("Estados / Verificação, revogado", pill("Certificado revogado", "red", "x"),
                         "Este certificado foi revogado pelo Skillproof em 20 dez 2026 e não vale como prova de competência.",
                         extra=[notice("neutral", "info", "A assinatura digital continua conferindo; o que mudou foi o status.",
                                       "Em caso de dúvida, fale com quem apresentou o certificado.")], border=RED_BORDER)


def s_verify_expired():
    return _verify_state("Estados / Verificação, expirado", pill("Certificado expirado", "amber", "clock"),
                         "A validade deste certificado terminou em 12 dez 2028.",
                         extra=[notice("neutral", "info", "A nota e as evidências da avaliação continuam públicas para consulta.")], border=AMBER_BORDER)


def s_verify_invalid():
    return _verify_state("Estados / Verificação, assinatura inválida", pill("Assinatura inválida", "red", "alert"),
                         "O conteúdo desta página não confere com a assinatura do Skillproof.", kvs=False, border=RED_BORDER,
                         extra=[notice("red", "alert", "Não use este certificado como prova.", "Peça à pessoa o link original ou o PDF com o QR code."),
                                kv("Hash calculado", "4d1e09a7c3b2f88e01d6a95c7e2b3f40", MONO, 13)])


def s_verify_not_found():
    c = col("Card", [
        frame("B", [icon("search", T2, 22, 20, 1.8)], width=52, height=52, cornerRadius=14, fill=CHIP, layout="horizontal", mainAlign="center",
              crossAlign="center", sizingH="fixed", sizingV="fixed"),
        title("Certificado não encontrado", 30),
        row("M", [text("Nenhum certificado tem o código", 14, T2), mono("SKP-7F3K-Q9DX", 14, T1)], gap=6),
        wrap_text("Confira o código no PDF ou escaneie o QR code de novo. Os códigos seguem o formato SKP-XXXX-XXXX.", 14, T2),
        row("Search", [row("Input", [mono("SKP-7F3K-Q9DX", 14, T1)], padding=[0, 14, 0, 14], height=46, cornerRadius=10, fill="#121117", stroke=PURPLE,
                           strokeWeight=1, sizingH="fill", sizingV="fixed"), button("Conferir", icon_right="arrow")], gap=10, sizingH="fill"),
    ], gap=16, padding=36, cornerRadius=18, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=620, sizingH="fixed")
    return public_screen("Estados / Verificação, não encontrado", [c], links=False, right=VERIFY_RIGHT, padding=[80, 48, 48, 48])


def s_verify_public():
    sig = col("Signature", [
        row("H", [icon("key", GREEN, 18, 16, 1.8), text("Assinatura conferida", 14, GREEN, style="Bold")], gap=8),
        wrap_text("O conteúdo desta página foi assinado pelo Skillproof com Ed25519 e confere com a chave pública publicada.", 13, T2, lineHeight=20),
        kv("Hash do conteúdo", "9c4e1a7b22f0b81d5e3307ac4f19d2e6\nb0a1e47c93f25d18e6a7c0b4f2d91e85", MONO, 12),
        button("Ver chave pública", "secondary", icon_right="external", size="sm"),
    ], gap=12, padding=24, cornerRadius=14, fill=GREEN_BG, stroke=GREEN_BORDER, strokeWeight=1, width=360, sizingH="fixed")
    head = row("Head", [_verify_head(pill("Certificado válido", "green", "check"), body=None), sig], gap=20, sizingH="fill", crossAlign="min")
    head["children"][0]["props"]["sizingH"] = "fill"

    def score_card(label, score, weight, lines_):
        return card(f"Score/{label}", [row("H", [title(label, 17), spacer(), text(f"peso {weight}", 12, T3)], sizingH="fill"),
                                       title(str(score), 40, T1), divider()] + lines_, gap=12)

    def ln(a, b):
        return row(f"L/{a}", [text(a, 13, T2, sizingH="fill"), text(b, 13, T1, style="Bold", features={"tnum": True})], sizingH="fill")
    scores = col("Scores", [title("Notas", 26), stretch("Cards", [
        score_card("Teoria", 87, "20%", [ln("Questões corretas", "13 de 15"),
                                         wrap_text("As questões da teoria não são publicadas, para não expor o banco de questões.", 12, T3, lineHeight=18)]),
        score_card("Code challenge", 78, "40%", [ln("Testes (3 de 3 etapas)", "60 de 60"), ln("Revisão de código pela IA", "18 de 40")]),
        score_card("Defesa técnica", 86, "40%", [ln("Compreensão do código", "23 de 25"), ln("Justificativa das decisões", "21 de 25"),
                                                 ln("Domínio dos conceitos", "17 de 20"), ln("Identificar problemas", "13 de 15"), ln("Propor melhorias", "12 de 15")]),
    ], gap=20, sizingH="fill", crossAlign="min")], gap=18, sizingH="fill")
    code = card("Code challenge", [
        title("Code challenge", 22),
        row("Repo", [kv("Repositório", REPO, MONO, 13), kv("Commit avaliado", "a3f9c21e0b7d4c1f9a2e5b8c3d6f0a1b2c3d4e5f", MONO, 13)], gap=48),
        row("Note", [icon("info", T3, 16, 13), text("O repositório pode mudar depois da avaliação. A nota vale para o commit acima.", 12.5, T3)], gap=8),
        stretch("Steps", [_ev_step("Etapa 1 · Busca nos documentos", "6/6 testes"), _ev_step("Etapa 2 · Resposta com citações", "7/7 testes"),
                      _ev_step("Etapa 3 · Recusa e nova tentativa", "5/5 testes")], gap=12, sizingH="fill"),
        col("Review", [row("RH", [icon("sparkle", LILAC, 16, 14), text("Revisão de código pela IA", 13, LILAC, style="Bold")], gap=8),
                       wrap_text("Separação clara entre busca, geração e validação. O limiar de similaridade está fixo em src/retriever.py:43 e não é "
                                 "configurável; o tratamento de erro da chamada ao LLM repete sem limite de tentativas.", 13.5, T1, lineHeight=21)],
            gap=8, padding=18, cornerRadius=12, fill=INFO_BG, sizingH="fill"),
    ], gap=16, padding=28)

    def qa(n, q, a, ev):
        return col(f"QA {n}", [pill(f"Pergunta {n}", "neutral"), text(q, 15, T1, style="Bold", sizingH="fill", textAutoResize="height", lineHeight=23),
                               row("A", [frame("Bar", width=2, fill=CARD_BORDER, sizingV="fill", sizingH="fixed"), wrap_text(a, 13.5, T2, lineHeight=21)],
                                   gap=14, sizingH="fill", crossAlign="min"),
                               row("Ev", [icon("check", GREEN, 16, 12, 2.4), col("T", [text("Avaliação", 11.5, GREEN, style="Bold"),
                                                                                        wrap_text(ev, 12.5, T1, lineHeight=19)], gap=2, sizingH="fill")],
                                   gap=10, crossAlign="min", padding=14, cornerRadius=10, fill=GREEN_BG, sizingH="fill")],
                   gap=12, padding=20, cornerRadius=14, fill=OPT, stroke=CARD_BORDER, strokeWeight=1, sizingH="fill")
    defense = card("Defense", [
        row("H", [title("Defesa técnica", 22), spacer(), text("Mostrando 2 de 6", 12.5, T3)], sizingH="fill"),
        wrap_text("Perguntas geradas pela IA a partir do código, respostas da candidata e a justificativa da avaliação.", 13.5, T2),
        stretch("QAs", [
            qa(1, "Por que você escolheu chunks de 400 tokens com sobreposição de 50?",
               "Testei 200 e 800 com as perguntas do eval. Com 200 a resposta perdia contexto de tabela; com 800 a citação ficava vaga. A sobreposição evita cortar uma regra no meio.",
               "Justificou com experimento próprio e relacionou o tamanho do chunk à qualidade da citação."),
            qa(3, "Seu retriever descarta trechos com score abaixo de 0,72. O que acontece com perguntas muito curtas?",
               "O embedding de pergunta curta carrega pouco sinal e os scores caem, então o limiar fixo pode descartar tudo. Eu calibraria com o set de eval por faixa de tamanho da pergunta.",
               "Identificou o problema no próprio código e propôs calibração com dados."),
        ], gap=16, sizingH="fill", crossAlign="min"),
        row("More", [button("Ver as 6 perguntas", "secondary", icon_right="arrow", size="sm")]),
    ], gap=16, padding=28)
    tl_items = [("13:58", "Tentativa iniciada na trilha AI Engineer"), ("14:31", "Teoria concluída com 87"),
                ("14:36", "Repositório criado a partir do template"), ("14:52", "Etapa 1 aceita no commit 51c0e9a"),
                ("15:19", "Etapa 2 aceita no commit 8d24f31"), ("15:33", "Etapa 3 aceita no commit a3f9c21"),
                ("15:41", "Defesa técnica concluída com 86"), ("15:44", "Certificado emitido")]
    tl = card("Timeline", [title("Linha do tempo", 22), text("Horários registrados pelo servidor do Skillproof, não pelo commit.", 13, T3)] +
              [row(f"T/{t}", [frame("Dot", width=10, height=10, cornerRadius=5, fill=GREEN if i == len(tl_items) - 1 else LILAC, sizingH="fixed", sizingV="fixed"),
                              text(f"12 dez 2026, {t}", 13, T3, features={"tnum": True}, width=150, sizingH="fixed"), text(d, 13.5, T1)], gap=14)
               for i, (t, d) in enumerate(tl_items)], gap=14, padding=28)
    footer = row("Footer", [logo(16), spacer(), text("Verificação pública · sem login · status HTTP 200", 12.5, T3)], sizingH="fill", padding=[24, 0, 0, 0],
                 stroke=LINE, strokeWeight=1, strokeSides=[1, 0, 0, 0])
    return public_screen("10 Verificação pública", [head, scores, code, defense, tl, footer], height=2290, gap=28, padding=[40, 120, 40, 120],
                         links=False, right=VERIFY_RIGHT, cross="min")


# ======================================================================
# Admin
# ======================================================================
def _status_pill(s):
    tone = {"Aprovada": "green", "Reprovada": "red", "Pausada": "amber"}.get(s, "purple")
    return pill(s, tone)


def _signals(s):
    return text(s, 13, T3 if s == "Nenhum" else AMBER, style="Regular" if s == "Nenhum" else "Bold")


def s_admin_list():
    rows_ = [["Ana Ribeiro", "AI Engineer", _status_pill("Aprovada"), "83", _signals("3 sinais"), "12 dez, 15:44"],
             ["Bruno Lima", "Full Stack", _status_pill("Code challenge"), "–", _signals("Nenhum"), "12 dez, 15:30"],
             ["Carla Souza", "Data Engineer", _status_pill("Pausada"), "–", _signals("1 sinal"), "12 dez, 15:36"],
             ["Diego Alves", "AI Engineer", _status_pill("Reprovada"), "65", _signals("Nenhum"), "12 dez, 14:02"],
             ["Elisa Prado", "Full Stack", _status_pill("Teoria"), "–", _signals("Nenhum"), "12 dez, 13:55"],
             ["Felipe Rocha", "AI Engineer", _status_pill("Defesa"), "–", _signals("5 sinais"), "12 dez, 13:40"],
             ["Gabi Nunes", "Data Engineer", _status_pill("Aprovada"), "77", _signals("Nenhum"), "11 dez, 18:21"]]

    def fchip(label, active=False):
        return row(f"F/{label}", [text(label, 12.5, T1 if active else T2, style="Bold" if active else "Regular")], padding=[7, 12, 7, 12], cornerRadius=999,
                   fill=PURPLE_SOFT if active else "none", stroke=PURPLE if active else CARD_BORDER, strokeWeight=1)
    filters = card("Filters", [row("F", [
        icon("filter", T2, 16, 14), text("Trilha", 12.5, T3), fchip("AI Engineer", True), fchip("Full Stack"), fchip("Data Engineer"),
        frame("Sep", width=1, height=22, fill=LINE, sizingH="fixed", sizingV="fixed"),
        text("Status", 12.5, T3), fchip("Em andamento"), fchip("Pausada"), fchip("Aprovada"), fchip("Reprovada"),
        frame("Sep2", width=1, height=22, fill=LINE, sizingH="fixed", sizingV="fixed"), fchip("Com sinais"),
    ], gap=10, sizingH="fill", wrap=True, crossGap=10)], padding=[16, 20, 16, 20])
    tbl = card("Attempts", [row("H", [title("Tentativas", 17), spacer(), text("128 tentativas · 7 nesta página", 12.5, T3)], sizingH="fill", padding=[0, 20, 0, 20]),
                            table(["Candidato", "Trilha", "Status", "Nota", "Sinais", "Atualizado"], rows_, [None, 150, 150, 70, 110, 120])],
               gap=16, padding=[20, 0, 8, 0])
    return app_screen("Estados / Admin, tentativas", [page_header("Admin", "Tentativas"), filters, tbl], active="Tentativas", admin=True, gap=18)


def _admin_detail_content():
    head = row("Head", [
        col("T", [text("Tentativas  /  Ana Ribeiro", 12.5, T2), row("N", [title("Ana Ribeiro", 32), pill("Aprovada", "green", "check")], gap=12),
                  row("M", [text("AI Engineer", 13, LILAC, style="Bold"), mono("SKP-7F3K-Q9DM", 12.5, T2)], gap=12)], gap=6, sizingH="fill"),
        button("Zerar carência", "secondary", icon_left="refresh"), button("Revogar certificado", "danger-outline", icon_left="x"),
    ], gap=10, sizingH="fill", crossAlign="max")

    def sig(head_, sub):
        return row(f"Sig/{head_}", [icon("alert", AMBER, 18, 16, 1.8), col("T", [text(head_, 14, T1, style="Bold"), text(sub, 12.5, T2)], gap=3, sizingH="fill")],
                   gap=12, padding=14, cornerRadius=10, fill=OPT, crossAlign="min", sizingH="fill")
    signals = card("Signals", [row("H", [title("Sinais de integridade", 17), spacer(), pill("3 sinais", "amber")], sizingH="fill"),
                               text("Só o admin vê. Nenhum sinal muda a nota sozinho.", 12.5, T3),
                               sig("Troca de aba durante a teoria", "3 vezes, nas questões 4, 9 e 11"),
                               sig("Tentativa de colar na defesa", "2 vezes, nas perguntas 2 e 5"),
                               sig("Commit concentrado", "Um commit com 84% das linhas do diff final")], gap=12)
    alerts = card("Alerts", [title("Alertas técnicos", 17),
                             row("A", [icon("pause", LILAC, 18, 16, 1.8), col("T", [text("Serviço de IA sem resposta", 14, T1, style="Bold"),
                                                                                     wrap_text("3 tentativas às 15:36; pausada e retomada pelo admin às 15:39", 12.5, T2,
                                                                                               lineHeight=19)], gap=3, sizingH="fill")],
                                 gap=12, padding=14, cornerRadius=10, fill=OPT, crossAlign="min", sizingH="fill")], gap=12)
    notes = card("Scores", [title("Notas", 17), row("M", [_mini("Teoria", "87", T1), _mini("Code challenge", "78", T1)], gap=12, sizingH="fill"),
                            row("M2", [_mini("Defesa", "86", T1), _mini("Final", "83", GREEN)], gap=12, sizingH="fill")], gap=12)
    return [head, row("Body", [col("L", [signals, alerts], gap=20, sizingH="fill"), col("R", [notes], gap=20, width=380, sizingH="fixed")], gap=20,
                      crossAlign="min", sizingH="fill")]


def s_admin_detail():
    return app_screen("Estados / Admin, detalhe da tentativa", _admin_detail_content(), active="Tentativas", admin=True)


def s_admin_revoke():
    modal = col("Modal", [
        row("H", [frame("B", [icon("alert", RED, 20, 18, 1.8)], width=40, height=40, cornerRadius=10, fill=RED_BG, stroke=RED_BORDER, strokeWeight=1,
                        layout="horizontal", mainAlign="center", crossAlign="center", sizingH="fixed", sizingV="fixed"),
                  col("T", [title("Revogar este certificado?", 22), row("M", [mono("SKP-7F3K-Q9DM", 12.5, T2), text("Ana Ribeiro, AI Engineer", 12.5, T2)], gap=10)],
                      gap=4, sizingH="fill")], gap=14, sizingH="fill"),
        wrap_text("A página de verificação passa a mostrar “Certificado revogado” para qualquer pessoa. Não é possível desfazer.", 14, T2),
        col("Field", [text("Motivo", 12.5, T2, style="Bold"),
                      col("Area", [wrap_text("Defesa feita por outra pessoa, confirmado em revisão com a candidata.", 14, T1, lineHeight=21)], padding=14,
                          cornerRadius=10, fill="#121117", stroke=PURPLE, strokeWeight=1, sizingH="fill", height=96, sizingV="fixed"),
                      text("Obrigatório. Fica no registro da tentativa.", 12, T3)], gap=8, sizingH="fill"),
        row("A", [spacer(), button("Cancelar", "secondary"), button("Revogar certificado", "danger", icon_left="x")], gap=10, sizingH="fill"),
    ], gap=18, padding=28, cornerRadius=18, fill=CARD, stroke=CARD_BORDER, strokeWeight=1, width=520, sizingH="fixed",
        effects=[{"type": "dropShadow", "color": "#00000099", "offset": [0, 24], "radius": 60}])
    overlay = [frame("Scrim", width=1440, height=900, fill="#05040ACC", absolute=True, x=0, y=0, sizingH="fixed", sizingV="fixed"),
               frame("Modal wrap", [modal], width=1440, height=900, absolute=True, x=0, y=0, layout="vertical", mainAlign="center", crossAlign="center",
                     sizingH="fixed", sizingV="fixed")]
    return app_screen("Estados / Admin, revogar certificado", _admin_detail_content(), active="Tentativas", admin=True, overlay=overlay)


# ======================================================================
TELAS = [s_landing, s_signup, s_choose_track, s_theory, s_challenge, s_challenge_refused, s_defense, s_result_approved, s_certificate_pdf, s_verify_public]
ESTADOS = [s_login_blocked, s_dash_progress, s_dash_cooldown, s_dash_certified,
           s_paused, s_theory_expired, s_theory_retry, s_theory_passed,
           s_challenge_terms, s_creating_repo, s_repo_error, s_challenge_pipeline,
           s_challenge_closed, s_analyzing, s_defense_ready, s_defense_evaluating,
           s_result_failed, s_certificate_app, s_admin_list, s_admin_detail,
           s_admin_revoke, s_verify_revoked, s_verify_expired, s_verify_invalid,
           s_verify_not_found]
