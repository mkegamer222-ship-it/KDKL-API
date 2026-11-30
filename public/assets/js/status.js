/* Status: uma leitura por abertura, atualização manual, zero polling. */
(() => {
  'use strict';

  const $ = (seletor) => document.querySelector(seletor);

  function duracaoHumana(segundos) {
    const s = Number(segundos) || 0;
    const dias = Math.floor(s / 86400);
    const horas = Math.floor((s % 86400) / 3600);
    const minutos = Math.floor((s % 3600) / 60);
    if (dias) return `${dias}d ${horas}h`;
    if (horas) return `${horas}h ${minutos}m`;
    if (minutos) return `${minutos}m ${s % 60}s`;
    return `${s}s`;
  }

  function linhaVerificacao(rotulo, valor, ok = true) {
    return `<div class="linha entre" style="padding: 9px 0; border-bottom: 1px solid var(--line)">
      <span class="texto-suave" style="font-size: .88rem">${rotulo}</span>
      <span class="linha" style="gap: 8px; font-size: .84rem">
        <span style="width: 7px; height: 7px; border-radius: 50%; background: ${ok ? 'var(--verde)' : 'var(--vermelho)'}"></span>
        <span class="mono">${valor}</span>
      </span>
    </div>`;
  }

  function linhaBiblioteca(rotulo, valor) {
    return `<div class="linha entre">
      <span class="texto-suave" style="font-size: .9rem">${rotulo}</span>
      <strong style="font-family: var(--fonte-mono); font-size: 1.1rem">${valor}</strong>
    </div>`;
  }

  async function carregar() {
    const botao = $('#atualizar');
    botao?.setAttribute('disabled', 'disabled');
    try {
      const [saude, estatisticas] = await Promise.all([
        fetch(window.kdkl.apiUrl('/v1/saude'), { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)),
        fetch(window.kdkl.apiUrl('/v1/estatisticas'), { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)),
      ]);

      if (!saude) throw new Error('sem resposta');

      $('#st-status').textContent = saude.status === 'ok' ? 'Operacional' : 'Degradado';
      $('#st-status').style.color = saude.status === 'ok' ? 'var(--verde)' : 'var(--vermelho)';
      $('#st-status-sub').textContent = `${saude.marca} · ${new Date(saude.agora).toLocaleTimeString('pt-BR')}`;
      $('#st-versao').textContent = `v${saude.versao}`;
      $('#st-uptime').textContent = duracaoHumana(saude.uptimeSegundos);
      $('#st-latencia').textContent = `${saude.uso?.latenciaMediaMs ?? 0} ms`;

      $('#st-titulos').textContent = String(saude.catalogo?.titulos ?? '—');
      $('#st-fontes').textContent = String(saude.catalogo?.fontes ?? '—');
      $('#st-generos').textContent = String(saude.catalogo?.generos ?? '—');

      $('#st-verificacoes').innerHTML = [
        linhaVerificacao('Armazenamento', saude.verificacoes?.armazenamento ?? '—', saude.verificacoes?.armazenamento === 'ok'),
        linhaVerificacao('Catálogo', saude.verificacoes?.catalogo ?? '—', saude.verificacoes?.catalogo === 'ok'),
        linhaVerificacao('Iframe obrigatório', saude.verificacoes?.iframeObrigatorio ? 'sim' : 'não', Boolean(saude.verificacoes?.iframeObrigatorio)),
        linhaVerificacao('Modo de acesso', saude.verificacoes?.modoAberto ? 'aberto' : 'com chave', true),
        linhaVerificacao('Origens autorizadas', String(saude.verificacoes?.origensAutorizadas ?? 0), true),
      ].join('');

      if (estatisticas) {
        $('#st-biblioteca').innerHTML = [
          linhaBiblioteca('Favoritos', estatisticas.biblioteca?.favoritos ?? 0),
          linhaBiblioteca('Progressos salvos', estatisticas.biblioteca?.progressos ?? 0),
          linhaBiblioteca('Concluídos', estatisticas.biblioteca?.concluidos ?? 0),
          linhaBiblioteca('Embeds emitidos', estatisticas.plataforma?.embeds ?? 0),
          linhaBiblioteca('Sessões abertas', estatisticas.plataforma?.sessoes ?? 0),
        ].join('');

        const mais = estatisticas.biblioteca?.maisAssistidos || [];
        $('#st-mais').innerHTML = mais.length
          ? mais
              .map(
                (item, indice) => `<div class="linha entre" style="font-size: .86rem">
                  <span class="linha" style="gap: 10px"><span class="mono suave">${String(indice + 1).padStart(2, '0')}</span>${item.titulo}</span>
                  <span class="mono suave">${item.sessoes}</span>
                </div>`,
              )
              .join('')
          : '<span class="suave" style="font-size: .84rem">Nenhum progresso registrado ainda.</span>';

        const rotas = saude.uso?.rotasMaisUsadas || [];
        $('#st-rotas').innerHTML = rotas.length
          ? rotas
              .map(
                (rota) => `<tr><td><code>${rota.rota}</code></td><td>${rota.total}</td><td>${rota.media} ms</td></tr>`,
              )
              .join('')
          : '<tr><td colspan="3" class="suave">Sem chamadas registradas.</td></tr>';
      }

      $('#st-cache').innerHTML = [
        ['HTML e assets', 'cache de borda + ETag'],
        ['Leituras /v1', 's-maxage 60s · SWR 600s'],
        ['Respostas sem mudança', '304 (sem corpo)'],
        ['Embed / player', 'private, no-store'],
      ]
        .map(
          ([rotulo, valor]) => `<div class="linha entre">
            <span class="texto-suave">${rotulo}</span>
            <span class="mono" style="font-size: .78rem; color: var(--muted)">${valor}</span>
          </div>`,
        )
        .join('');

      $('#st-atualizado').textContent = `Atualizado em ${new Date().toLocaleString('pt-BR')} · leitura única, sem polling`;
    } catch {
      $('#st-status').textContent = 'Indisponível';
      $('#st-status').style.color = 'var(--vermelho)';
      $('#st-status-sub').textContent = 'não foi possível falar com a API';
      $('#st-atualizado').textContent = 'Falha ao consultar a API.';
    } finally {
      botao?.removeAttribute('disabled');
    }
  }

  function inicializar() {
    const ano = $('#ano');
    if (ano) ano.textContent = String(new Date().getFullYear());
    $('#atualizar')?.addEventListener('click', carregar);
    carregar();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicializar);
  else inicializar();
})();
