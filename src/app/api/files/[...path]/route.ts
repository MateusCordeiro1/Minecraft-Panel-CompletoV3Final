import { NextResponse } from 'next/server';
import path from 'path';
import fsp from 'fs/promises';
import fs from 'fs';

const BASE_DIR = process.cwd();

const getExistingServers = () => {
    const ignored = new Set(['.next', 'node_modules', 'public', 'src', '.git', 'app', 'logs', 'temp_uploads']);
    try {
        return fs.readdirSync(BASE_DIR, { withFileTypes: true })
            .filter(e => e.isDirectory() && !e.name.startsWith('.') && !ignored.has(e.name))
            .map(e => e.name);
    } catch { return []; }
};

export async function GET(request: Request, { params }: { params: { path: string[] } }) {
    const pathSegments = params.path || [];
    const [serverId, ...subpathParts] = pathSegments;
    const subpath = subpathParts.join('/') || '';

    if (!serverId || !getExistingServers().includes(serverId)) {
        return NextResponse.json({ message: 'Servidor não encontrado.' }, { status: 404 });
    }

    const serverDir = path.resolve(BASE_DIR, serverId);
    const requestedPath = subpath ? path.resolve(serverDir, subpath) : serverDir;

    if (!requestedPath.startsWith(serverDir)) {
        return NextResponse.json({ message: 'Acesso negado.' }, { status: 403 });
    }

    try {
        console.log(`[File API GET] Acessando caminho: ${requestedPath}`); // Log do caminho
        const stats = await fsp.stat(requestedPath);
        console.log(`[File API GET] Stats para ${requestedPath}: isDirectory=${stats.isDirectory()}, isFile=${stats.isFile()}`); // Log dos stats

        if (stats.isDirectory()) {
            const dirents = await fsp.readdir(requestedPath, { withFileTypes: true });
            const files = await Promise.all(
                dirents.map(async (dirent) => {
                    const filePath = path.join(requestedPath, dirent.name);
                    try {
                        const fileStats = await fsp.stat(filePath);
                        return {
                            name: dirent.name,
                            isDirectory: dirent.isDirectory(),
                            size: fileStats.size,
                            lastModified: fileStats.mtime.toISOString(),
                        };
                    } catch {
                        return { name: dirent.name, isDirectory: dirent.isDirectory(), size: 0, lastModified: new Date(0).toISOString() };
                    }
                })
            );
            files.sort((a, b) => {
                if (a.isDirectory && !b.isDirectory) return -1;
                if (!a.isDirectory && b.isDirectory) return 1;
                return a.name.localeCompare(b.name);
            });
            return NextResponse.json(files);

        } else if (stats.isFile()) {
            const content = await fsp.readFile(requestedPath, 'utf8');
            return new Response(content, { headers: { 'Content-Type': 'text/plain' } });
        }

        return NextResponse.json({ message: 'Tipo de arquivo não suportado.' }, { status: 400 });

    } catch (error: any) {
        console.error('File API Error:', error); // Manter o log de erro
        if (error.code === 'ENOENT') {
            return NextResponse.json({ message: 'Caminho não encontrado.' }, { status: 404 });
        }
        return NextResponse.json({ message: `Falha ao acessar o caminho: ${error.message}` }, { status: 500 });
    }
}
