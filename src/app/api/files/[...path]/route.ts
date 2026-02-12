import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';

const SERVERS_DIRECTORY = process.cwd();

async function getFiles(req: NextRequest, { params }: { params: { path: string[] } }) {
    const serverId = params.path[0];
    const decodedPath = params.path.slice(1).map(p => decodeURIComponent(p)).join('/');
    const serverPath = path.join(SERVERS_DIRECTORY, serverId);
    const requestedPath = path.join(serverPath, decodedPath);

    // Security check to prevent path traversal
    if (!requestedPath.startsWith(serverPath)) {
        return NextResponse.json({ message: 'Acesso negado.' }, { status: 403 });
    }

    const isFileContentRequest = req.nextUrl.searchParams.get('content') === 'true';

    try {
        const stats = await fs.stat(requestedPath);

        if (isFileContentRequest) {
            if (stats.isDirectory()) {
                return NextResponse.json({ message: 'O caminho especificado é um diretório, não um arquivo.' }, { status: 400 });
            }
            const content = await fs.readFile(requestedPath, 'utf-8');
            return new NextResponse(content, { headers: { 'Content-Type': 'text/plain' } });
        } else {
            if (!stats.isDirectory()) {
                 return NextResponse.json([]);
            }
            const items = await fs.readdir(requestedPath, { withFileTypes: true });
            const fileDetails = await Promise.all(
                items.map(async item => {
                    const itemPath = path.join(requestedPath, item.name);
                    try {
                        const itemStats = await fs.stat(itemPath);
                        return {
                            name: item.name,
                            isDirectory: item.isDirectory(),
                            size: itemStats.size,
                            lastModified: itemStats.mtime.toISOString(),
                        };
                    } catch {
                        return {
                            name: item.name,
                            isDirectory: item.isDirectory(),
                            size: 0,
                            lastModified: new Date(0).toISOString(),
                        };
                    }
                })
            );
            return NextResponse.json(fileDetails.sort((a, b) => (b.isDirectory ? 1 : -1) - (a.isDirectory ? 1 : -1) || a.name.localeCompare(b.name)));
        }
    } catch (error: any) {
        if (error.code === 'ENOENT') {
            return NextResponse.json([]); // Return empty array if path not found
        }
        console.error('API Error:', error);
        return NextResponse.json({ message: error.message || 'Erro interno do servidor.' }, { status: 500 });
    }
}

export { getFiles as GET };
