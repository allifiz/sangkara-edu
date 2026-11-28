import express from 'express';
import path from 'node:path';
import {app} from './app.js';
app.use(express.static(path.resolve('dist')));
app.get('/{*path}',(req,res)=>res.sendFile(path.resolve('dist/index.html')));
app.listen(Number(process.env.PORT||3000),()=>console.log('Sangkara Edu API ready'));
