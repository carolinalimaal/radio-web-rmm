<!-- Configuração do Icecast (servidor de streaming).
     Os campos __ASSIM__ são preenchidos pelo entrypoint.sh com os valores do .env. -->
<icecast>
    <location>UFPA - Redes Multimidia</location>
    <admin>admin@localhost</admin>
    <hostname>localhost</hostname>

    <limits>
        <clients>100</clients>            <!-- máximo de ouvintes simultâneos -->
        <sources>5</sources>              <!-- máximo de fontes (mountpoints) -->
        <queue-size>524288</queue-size>   <!-- fila por ouvinte; se estourar, o ouvinte lento é desconectado -->
        <client-timeout>30</client-timeout>
        <header-timeout>15</header-timeout>
        <source-timeout>10</source-timeout>
        <!-- Rajada inicial: ao conectar, o ouvinte recebe estes bytes "do passado",
             o que acelera o início da reprodução (mas aumenta a latência). -->
        <burst-on-connect>1</burst-on-connect>
        <burst-size>65535</burst-size>
    </limits>

    <authentication>
        <source-password>__SOURCE_PASSWORD__</source-password>
        <admin-user>admin</admin-user>
        <admin-password>__ADMIN_PASSWORD__</admin-password>
    </authentication>

    <listen-socket>
        <port>8000</port>
    </listen-socket>

    <!-- Serve também os arquivos da pasta web (a página da rádio) -->
    <fileserve>1</fileserve>

    <paths>
        <basedir>/tmp</basedir>
        <logdir>/var/log/icecast-radio</logdir>
        <webroot>__WEBROOT__</webroot>
        <adminroot>__ADMINROOT__</adminroot>
    </paths>

    <logging>
        <accesslog>access.log</accesslog>
        <errorlog>error.log</errorlog>
        <loglevel>3</loglevel>
    </logging>

    <security>
        <chroot>0</chroot>
    </security>
</icecast>
