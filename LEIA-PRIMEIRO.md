# Correção do QR do WhatsApp — PetHub

## Colocar no projeto

1. Guarde uma cópia do seu arquivo atual `backend/services/whatsappService.js` para permitir reversão de código.
2. Extraia este ZIP e copie a pasta `backend` para a pasta principal do projeto, onde fica o `package.json`. Substitua o arquivo quando solicitado.
3. A pasta `tests` contém apenas a regressão automatizada; pode ser mantida no projeto.
4. Publique a alteração pelo GitHub/Render como costuma fazer. Não há instalador de Windows, migration ou alteração do `package.json` neste pacote.
5. Após o deploy, abra Marketing → Conectar WhatsApp. A atualização reinicia o processo no Render; os vínculos persistidos continuam usando o mecanismo já existente de recuperação.

## Conferir após publicar

O log novo deve conter `[WhatsApp][empresa:...] protocolo ...; cliente Web`.
O resultado esperado é aparecer o QR e, depois de lê-lo no celular, o log `pronto para envio`.

Se continuar ocorrendo 405, envie a linha de protocolo e a próxima linha de encerramento. Nesse caso a correção preserva o vínculo e pausa a repetição, com mensagem explicando a recusa. Não é necessário apagar tabelas ou credenciais.

O 404 genérico informado no navegador não teve sua URL identificada; não foi atribuído ao WhatsApp. O trecho do Render confirmou uma recusa 405 da conexão externa, que é outra ocorrência.

## Limite da validação

80 testes locais passaram, incluindo regressão do serviço, disparador, IA e Planos/Pacotes. Os eventos externos foram controlados nos testes: isso não comprova pareamento com o WhatsApp real nem conexão ininterrupta por 24 horas. A confirmação final depende do deploy e da leitura do QR no celular.
