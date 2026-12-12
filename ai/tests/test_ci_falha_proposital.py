"""#99: falha proposital para comprovar que o CI do ai fica vermelho. Revertido no mesmo PR."""


def test_falha_proposital_para_o_ci() -> None:
    assert 1 + 1 == 3, "falha proposital da #99: o CI ai deve ficar vermelho"
