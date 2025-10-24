const express = require('express');
const { WebSocketServer } = require('ws');
const WebSocket = require('ws');
const bodyParser = require('body-parser');
const Stripe = require('stripe');
const winston = require('winston');
// const wscat = require('wscat');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;

// Logger setup
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
     winston.format.timestamp(),
     winston.format.json()
  ),
  transports: [new winston.transports.File({filename: 'logs/app.log'})]
});

// middlewares
app.use('/webhook', bodyParser.raw({type: 'application/json'}));
app.use(bodyParser.json());

const server = app.listen(port, '127.0.0.1', () => {
  logger.info(`Server running on port ${port}`);
  console.log(`Server running on port ${port}`);
});

// websocket server setup
const wss = new WebSocket.Server({server})

const client = new Set();

wss.on('connection', (ws)=>{
  logger.info('New client connected');

  client.add(ws);

  ws.on('close', () =>{
    logger.info('Client disconnected');
    client.delete(ws);
  })

  ws.on('error', (error) =>{
    logger.error(`WebSocket error: ${error}`);
  });

  
});

function broadcastNotification(message){
    client.forEach((client) => {
      if(client.readyState === WebSocket.OPEN){
        client.send(JSON.stringify(message));
      };
    });
  };

// Stripe setup

const stripe = new Stripe(process.env.STRIPE_API_KEY);

// webhook endpoint
app.post('/webhook', async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;


  try{
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.WEBHOOK_SECRET);
  }
  catch(err){
    logger.error(`Webhook signature verification failed: ${err.message}`); 
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'payment_intent.succeeded'){
    const paymentIntent = event.data.object;
    const paymentData = {
      paymentId: paymentIntent.id,
      amount: paymentIntent.amount/100,
      clientId: paymentIntent.metadata.clientId,
      timestamp: new Date(paymentIntent.created * 1000).toISOString()
    };

    // logs payment succeeded info to the log file
    logger.info(`payment succeeded: ${JSON.stringify(paymentData)}`);

    broadcastNotification({
      type: 'payment_confirmation', 
      data: {
        message: `Payment of $${paymentData.amount} confirmed for client ${paymentData.clientId}`,
      },
      paymentId: paymentData.paymentId, 
      timestamp: paymentData.timestamp
    })

    res.status(200).json({received: true});
  }else{
    res.status(200).json({received: true});
  }

  
}); 

