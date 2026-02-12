const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { exec, spawn } = require('child_process');
const fs = require('fs-extra');
const path = require('path');
const axios = require('axios');
const xml2js = require('xml2js');
const next = require('next');

const dev = process.env.NODE_ENV !== 'production';
const nextApp = next({ dev });
const handle = nextApp.getRequestHandler();

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const SERVERS_DIR = path.join(__dirname, 'servers');
const PID_DIR = path.join(__dirname, 'server-pids');
fs.ensureDirSync(SERVERS_DIR);
fs.ensureDirSync(PID_DIR);

const runningServers = {}; // { serverName: { process: ChildProcess, type: 'java' | 'nix' } }

// --- Funções de busca de versão (sem alterações) ---
const getPaperVersions = async () => {
    try {
        const { data } = await axios.get('https://api.papermc.io/v2/projects/paper');
        return data.versions.reverse();
    } catch (error) {
        console.error('Error fetching Paper versions:', error);
        return [];
    }
};

const getPurpurVersions = async () => {
    try {
        const { data } = await axios.get('https://api.purpurmc.org/v2/purpur');
        return data.versions.reverse();
    } catch (error) {
        console.error('Error fetching Purpur versions:', error);
        return [];
    }
};

const getFabricVersions = async () => {
    try {
        const { data } = await axios.get('https://meta.fabricmc.net/v2/versions/game');
        return data.map(v => v.version).filter(v => v.release_target !== null);
    } catch (error) {
        console.error('Error fetching Fabric versions:', error);
        return [];
    }
};

const getVanillaVersions = async () => {
    try {
        const { data } = await axios.get('https://launchermeta.mojang.com/mc/game/version_manifest.json');
        return data.versions.filter(v => v.type === 'release').map(v => v.id);
    } catch (error) {
        console.error('Error fetching Vanilla versions:', error);
        return [];
    }
};

const getForgeVersions = async () => {
    try {
        const response = await axios.get('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
        const versions = Object.keys(response.data.promos)
            .map(key => key.replace('-latest', '').replace('-recommended', ''))
            .filter(key => /^\d+\.\d+(\.\d+)?$/.test(key));
        const uniqueVersions = [...new Set(versions)];
        return uniqueVersions.sort((a, b) => {
            const partsA = a.split('.').map(Number);
            const partsB = b.split('.').map(Number);
            for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
                const valA = partsA[i] || 0;
                const valB = partsB[i] || 0;
                if (valA !== valB) return valB - valA;
            }
            return 0;
        });
    } catch (error) {
        console.error('Error fetching Forge versions:', error);
        return [];
    }
};

const getNeoForgeVersions = async () => {
    try {
        const { data } = await axios.get('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml');
        const parser = new xml2js.Parser();
        const result = await parser.parseStringPromise(data);
        const versions = result.metadata.versioning[0].versions[0].version;
        const mcVersions = [...new Set(versions.map(v => '1.' + v.split('.')[0] + '.' + v.split('.')[1]))];
        return mcVersions.sort((a, b) => {
             const partsA = a.split('.').map(Number);
            const partsB = b.split('.').map(Number);
            for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
                const valA = partsA[i] || 0;
                const valB = partsB[i] || 0;
                if (valA !== valB) return valB - valA;
            }
            return 0;
        });
    } catch (error) {
        console.error('Error fetching NeoForge versions:', error);
        return [];
    }
};

const getSpigotVersions = async () => {
    try {
        const { data } = await axios.get('https://hub.spigotmc.org/versions/');
        const versionRegex = /href="(\d+\.\d+(\.\d+)?)\.json"/g;
        const versions = [];
        let match;
        while ((match = versionRegex.exec(data)) !== null) {
            versions.push(match[1]);
        }
        return versions.sort((a, b) => {
            const partsA = a.split('.').map(Number);
            const partsB = b.split('.').map(Number);
            for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
                const valA = partsA[i] || 0;
                const valB = partsB[i] || 0;
                if (valA !== valB) return valB - valA;
            }
            return 0;
        });
    } catch (error) {
        console.error('Error fetching or parsing Spigot versions:', error);
        return [];
    }
};

const versionCache = {};
const CACHE_TTL = 1000 * 60 * 60; // 1 hour

const versionGetters = {
    'paper': getPaperVersions,
    'purpur': getPurpurVersions,
    'fabric': getFabricVersions,
    'vanilla': getVanillaVersions,
    'forge': getForgeVersions,
    'neoforge': getNeoForgeVersions,
    'spigot': getSpigotVersions,
};


nextApp.prepare().then(() => {
    async function checkRunningServers() {
        try {
            const serverFolders = await fs.readdir(SERVERS_DIR);
            for (const serverName of serverFolders) {
                const pidPath = path.join(PID_DIR, serverName + '.pid');
                if (await fs.pathExists(pidPath)) {
                    const pid = parseInt(await fs.readFile(pidPath, 'utf8'), 10);
                    try {
                        process.kill(pid, 0);
                        console.log('Server ' + serverName + ' (PID: ' + pid + ') is running.');
                        runningServers[serverName] = { process: null, pid: pid, type: 'unknown' };
                    } catch (e) {
                        console.log('PID file for ' + serverName + ' found, but process is not running. Cleaning up.');
                        await fs.remove(pidPath);
                    }
                }
            }
        } catch (error) {
            if (error.code !== 'ENOENT') {
                console.error("Error checking running servers:", error);
            }
        }
    }

    checkRunningServers();

    io.on('connection', (socket) => {
        console.log('Painel conectado via Socket.IO');

        const emitExistingServers = async () => {
            try {
                const servers = await fs.readdir(SERVERS_DIR);
                const runningServerNames = Object.keys(runningServers);
                socket.emit('existing-servers', { servers, running: runningServerNames });
            } catch (error) {
                console.error('Error reading server directory:', error);
                socket.emit('existing-servers', { servers: [], running: [] });
            }
        };

        socket.on('get-initial-data', emitExistingServers);

        socket.on('get-versions-for-type', async (type) => {
            const now = Date.now();
            if (versionCache[type] && (now - versionCache[type].timestamp < CACHE_TTL)) {
                return socket.emit('version-list', { type, versions: versionCache[type].versions });
            }

            const getter = versionGetters[type];
            if (getter) {
                try {
                    const versions = await getter();
                    versionCache[type] = { versions, timestamp: now };
                    socket.emit('version-list', { type, versions });
                } catch (error) {
                    console.error('Error getting versions for ' + type + ':', error);
                    socket.emit('version-list', { type, versions: [] });
                }
            } else {
                console.warn('No version getter for type: ' + type);
                socket.emit('version-list', { type, versions: [] });
            }
        });

        socket.on('create-server', async ({ serverName, versionName, serverType }) => {
            const serverDir = path.join(SERVERS_DIR, serverName);
            console.log('[' + serverName + '] Starting creation: Type=' + serverType + ', Version=' + versionName);
            socket.emit('creation-status', 'Iniciando criação do servidor \'' + serverName + '\'...\n');

            try {
                await fs.ensureDir(serverDir);
                let downloadUrl = '';
                let serverJarName = 'server.jar';

                if (serverType === 'paper') {
                    const buildResponse = await axios.get('https://api.papermc.io/v2/projects/paper/versions/' + versionName + '/builds');
                    const latestBuild = buildResponse.data.builds.pop();
                    downloadUrl = 'https://api.papermc.io/v2/projects/paper/versions/' + versionName + '/builds/' + latestBuild.build + '/downloads/' + latestBuild.downloads.application.name;
                    serverJarName = 'paper-' + versionName + '-' + latestBuild.build + '.jar';
                } else if (serverType === 'purpur') {
                    downloadUrl = 'https://api.purpurmc.org/v2/purpur/' + versionName + '/latest/download';
                    serverJarName = 'purpur-' + versionName + '-latest.jar';
                } else if (serverType === 'vanilla') {
                    const manifest = await axios.get('https://launchermeta.mojang.com/mc/game/version_manifest.json');
                    const versionInfoUrl = manifest.data.versions.find(v => v.id === versionName).url;
                    const versionInfo = await axios.get(versionInfoUrl);
                    downloadUrl = versionInfo.data.downloads.server.url;
                    serverJarName = 'vanilla-' + versionName + '.jar';
                } else if (serverType === 'fabric') {
                    const loaderVersions = await axios.get('https://meta.fabricmc.net/v2/versions/loader');
                    const latestLoader = loaderVersions.data[0].version;
                    downloadUrl = 'https://meta.fabricmc.net/v2/versions/loader/' + versionName + '/' + latestLoader + '/0.11.2/server/jar';
                    serverJarName = 'fabric-server-launch.jar';
                } else if (serverType === 'spigot') {
                    socket.emit('creation-status', 'Spigot requer compilação. Isso pode demorar vários minutos...\n');
                    const buildToolsUrl = 'https://hub.spigotmc.org/jenkins/job/BuildTools/lastSuccessfulBuild/artifact/target/BuildTools.jar';
                    const buildToolsJar = path.join(serverDir, 'BuildTools.jar');

                    await downloadFile(buildToolsUrl, buildToolsJar, (progress) => {
                        socket.emit('creation-status', 'Baixando BuildTools: ' + progress + '%\n');
                    });
                    
                    socket.emit('creation-status', 'Compilando Spigot.jar. Isso levará um tempo...\n');
                    
                    await new Promise((resolve, reject) => {
                        const build = spawn('java', ['-jar', 'BuildTools.jar', '--rev', versionName], { cwd: serverDir });

                        build.stdout.on('data', (data) => socket.emit('creation-status', data.toString()));
                        build.stderr.on('data', (data) => socket.emit('creation-status', 'ERRO: ' + data.toString()));
                        build.on('close', (code) => {
                            if (code !== 0) return reject(new Error('BuildTools falhou com código ' + code));
                            const files = fs.readdirSync(serverDir);
                            const spigotJar = files.find(f => f.startsWith('spigot-') && f.endsWith('.jar'));
                            if (!spigotJar) return reject(new Error('Falha ao encontrar o Spigot jar compilado.'));
                            
                            fs.renameSync(path.join(serverDir, spigotJar), path.join(serverDir, 'server.jar'));
                            serverJarName = 'server.jar';
                            
                            fs.unlinkSync(buildToolsJar);
                            
                            resolve();
                        });
                    });
                }

                if (downloadUrl) {
                    const serverJarPath = path.join(serverDir, serverJarName);
                    socket.emit('creation-status', 'Baixando ' + serverJarName + '...\n');
                    await downloadFile(downloadUrl, serverJarPath, (progress) => {
                        socket.emit('creation-status', 'Progresso do download: ' + progress + '%\n');
                    });
                     if (serverType !== 'spigot') {
                        await fs.symlink(serverJarName, path.join(serverDir, 'server.jar'));
                     }
                }

                await fs.writeFile(path.join(serverDir, 'eula.txt'), 'eula=true');
                socket.emit('creation-status', 'Criação do servidor \'' + serverName + '\' concluída com sucesso!\n');

            } catch (error) {
                console.error('[' + serverName + '] Error creating server:', error);
                socket.emit('creation-status', 'ERRO: ' + error.message + '\n');
                await fs.remove(serverDir);
            } finally {
                emitExistingServers();
            }
        });

        socket.on('start-server', async ({ serverName }) => {
            if (runningServers[serverName]) {
                return console.log('Server ' + serverName + ' is already running.');
            }

            const serverDir = path.join(SERVERS_DIR, serverName);
            const startScriptPath = path.join(serverDir, 'start.sh');

            if (!await fs.pathExists(startScriptPath)) {
                const defaultScript = '#!/bin/bash\njava -Xms1G -Xmx2G -jar server.jar nogui';
                await fs.writeFile(startScriptPath, defaultScript, { mode: 0o755 });
            }
            
            await fs.chmod(startScriptPath, 0o755);

            const serverProcess = spawn('/bin/bash', [startScriptPath], {
                cwd: serverDir,
                stdio: ['pipe', 'pipe', 'pipe']
            });
            
            const pid = serverProcess.pid;
            await fs.writeFile(path.join(PID_DIR, serverName + '.pid'), pid.toString());

            runningServers[serverName] = { process: serverProcess, type: 'java' };
            console.log('Server ' + serverName + ' started with PID: ' + pid);
            io.emit('server-starting', { serverName });

            serverProcess.stdout.on('data', (data) => {
                io.emit('console-output', { serverName, output: data.toString() });
            });

            serverProcess.stderr.on('data', (data) => {
                io.emit('console-output', { serverName, output: data.toString() });
            });

            serverProcess.on('close', (code) => {
                console.log('Server ' + serverName + ' process exited with code ' + code);
                delete runningServers[serverName];
                fs.remove(path.join(PID_DIR, serverName + '.pid'));
                io.emit('server-stopped', { serverName });
            });
        });

        socket.on('stop-server', async ({ serverName }) => {
            const server = runningServers[serverName];
            if (server && server.process) {
                if (server.type === 'java' || server.type === 'unknown') { 
                     server.process.stdin.write('stop\n');
                    setTimeout(() => {
                        if (runningServers[serverName]) { 
                            server.process.kill('SIGKILL');
                            console.log('Forcefully killed server ' + serverName + '.');
                        }
                    }, 10000); 
                } else {
                     server.process.kill();
                }
            } else if (server && server.pid) { 
                 try {
                    process.kill(server.pid, 'SIGTERM');
                     console.log('Sent SIGTERM to server ' + serverName + ' (PID: ' + server.pid + ')');
                     setTimeout(() => {
                         try {
                             process.kill(server.pid, 0); 
                             process.kill(server.pid, 'SIGKILL'); 
                             console.log('Sent SIGKILL to server ' + serverName + ' (PID: ' + server.pid + ')');
                         } catch (e) { /* Already stopped */ }
                     }, 5000);
                 } catch(e) {
                     console.error('Failed to stop server ' + serverName + ' with PID ' + server.pid + ':', e.message);
                     fs.remove(path.join(PID_DIR, serverName + '.pid'));
                 }
            }
        });

        socket.on('send-command', ({ serverName, command }) => {
            const server = runningServers[serverName];
            if (server && server.process && server.process.stdin) {
                server.process.stdin.write(command + '\n');
            } else {
                console.log('Cannot send command to ' + serverName + ', it might not be fully running or attached.');
            }
        });
    });

    // Rota para o Next.js
    app.all('*', (req, res) => {
        return handle(req, res);
    });

    const PORT = process.env.PORT || 3001;
    server.listen(PORT, () => {
        console.log('Painel rodando na porta ' + PORT);
    });

}).catch(ex => {
    console.error(ex.stack);
    process.exit(1);
});

async function downloadFile(url, dest, onProgress) {
    const { data, headers } = await axios({
        url,
        method: 'GET',
        responseType: 'stream'
    });
    const totalLength = headers['content-length'];
    const writer = fs.createWriteStream(dest);
    let downloadedLength = 0;

    data.on('data', (chunk) => {
        downloadedLength += chunk.length;
        if (totalLength && onProgress) {
            const percentage = Math.floor((downloadedLength / totalLength) * 100);
            onProgress(percentage);
        }
    });

    data.pipe(writer);

    return new Promise((resolve, reject) => {
        writer.on('finish', resolve);
        writer.on('error', reject);
    });
}
