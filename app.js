const express = require('express');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const AWS = require('aws-sdk');

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.set('view engine', 'ejs');

const dynamoConfig = {
    region: 'us-east-1',
    endpoint: process.env.DYNAMODB_ENDPOINT || 'http://localhost:8000',
    accessKeyId: 'fakeMyKeyId',
    secretAccessKey: 'fakeSecretAccessKey'
};
const dynamodb = new AWS.DynamoDB(dynamoConfig);
const docClient = new AWS.DynamoDB.DocumentClient(dynamoConfig);
const TABLE_NAME = 'EventTickets';

const initTable = async () => {
    try {
        await dynamodb.createTable({
            TableName: TABLE_NAME,
            KeySchema: [{ AttributeName: 'ticketId', KeyType: 'HASH' }],
            AttributeDefinitions: [{ AttributeName: 'ticketId', AttributeType: 'S' }],
            ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 }
        }).promise();
    } catch (err) {
        if (err.code !== 'ResourceInUseException') console.error(err);
    }
};
initTable();

const storage = multer.diskStorage({
    destination: 'public/uploads/',
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

const calculatePricing = (category, qty, price) => {
    let total = qty * price;
    let discount = 0;
    if (category === 'VIP' && qty >= 4) discount = 0.10;
    else if (category === 'VVIP' && qty >= 2) discount = 0.15;
    
    return {
        totalAmount: total,
        finalAmount: total * (1 - discount),
        isDiscounted: discount > 0 ? "Được giảm giá" : "Không giảm giá"
    };
};

app.get('/', async (req, res) => {
    const { search, status } = req.query;
    try {
        let data = await docClient.scan({ TableName: TABLE_NAME }).promise();
        let tickets = data.Items;

        if (search) {
            tickets = tickets.filter(t => 
                t.eventName.toLowerCase().includes(search.toLowerCase()) || 
                t.holderName.toLowerCase().includes(search.toLowerCase())
            );
        }
        if (status) tickets = tickets.filter(t => t.status === status);

        res.render('index', { tickets });
    } catch (err) { res.status(500).send(err.message); }
});

app.get('/ticket/:id', async (req, res) => {
    try {
        const data = await docClient.get({ TableName: TABLE_NAME, Key: { ticketId: req.params.id } }).promise();
        res.json(data.Item);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/add', upload.single('image'), async (req, res) => {
    const { eventName, holderName, category, quantity, pricePerTicket, eventDate, status } = req.body;
    const qty = parseInt(quantity);
    const price = parseFloat(pricePerTicket);

    if (qty <= 0 || price <= 0) return res.send("Số lượng và giá phải > 0");
    if (new Date(eventDate) < new Date().setHours(0,0,0,0)) return res.send("Ngày không hợp lệ");
    if (!['Standard', 'VIP', 'VVIP'].includes(category)) return res.send("Hạng vé không hợp lệ");

    const pricing = calculatePricing(category, qty, price);

    const params = {
        TableName: TABLE_NAME,
        Item: {
            ticketId: uuidv4(),
            eventName, holderName, category, status, eventDate,
            quantity: qty,
            pricePerTicket: price,
            imageUrl: req.file ? `/uploads/${req.file.filename}` : '',
            ...pricing,
            createdAt: new Date().toISOString()
        }
    };
    await docClient.put(params).promise();
    res.redirect('/');
});

app.post('/edit/:id', upload.single('image'), async (req, res) => {
    const { eventName, category, quantity, pricePerTicket, status } = req.body;
    const qty = parseInt(quantity);
    const price = parseFloat(pricePerTicket);
    const pricing = calculatePricing(category, qty, price);
    
    let updateExpression = "set eventName = :n, category = :c, quantity = :q, pricePerTicket = :p, totalAmount = :ta, finalAmount = :fa, isDiscounted = :id, #st = :s";
    let expressionAttributeValues = {
        ":n": eventName, ":c": category, ":q": qty, ":p": price,
        ":ta": pricing.totalAmount, ":fa": pricing.finalAmount, ":id": pricing.isDiscounted, ":s": status
    };

    if (req.file) {
        updateExpression += ", imageUrl = :img";
        expressionAttributeValues[":img"] = `/uploads/${req.file.filename}`;
    }

    try {
        await docClient.update({
            TableName: TABLE_NAME,
            Key: { ticketId: req.params.id },
            UpdateExpression: updateExpression,
            ExpressionAttributeNames: { "#st": "status" },
            ExpressionAttributeValues: expressionAttributeValues
        }).promise();
        res.redirect('/');
    } catch (err) { res.status(500).send(err.message); }
});

app.get('/delete/:id', async (req, res) => {
    try {
        await docClient.delete({ TableName: TABLE_NAME, Key: { ticketId: req.params.id } }).promise();
        res.redirect('/');
    } catch (err) { res.status(500).send(err.message); }
});

app.listen(3000, () => console.log('Server running on port 3000'));